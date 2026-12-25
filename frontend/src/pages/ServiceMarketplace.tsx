import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Wrench,
  Search,
  MapPin,
  ShieldCheck,
  Star,
  Calendar,
  Scale,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Clock,
  ArrowLeft,
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { ServicesBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { CardGridSkeleton, EmptyState } from "../components/ui";
import SeoStructuredData from "../components/SeoStructuredData";
import { useSeo } from "../utils/useSeo";

interface ServiceCategory {
  id: string;
  name: string;
  slug: string;
  commissionPercent: number;
  _count?: { listings: number };
}

interface ServiceListingItem {
  id: string;
  title: string;
  description: string;
  scopeOfWork: string;
  inclusions: string[];
  exclusions: string[];
  customerRequirements?: string | null;
  pricingModel: string;
  basePrice: number;
  inspectionFee?: number | null;
  travelCharge?: number | null;
  estimatedDurationMins?: number | null;
  serviceAreas: string[];
  warrantyDays?: number | null;
  cancellationPolicy?: string | null;
  availabilityJson?: { slots?: string[]; blockedDates?: string[]; closedDays?: number[] } | null;
  isSponsoredDisplay?: boolean;
  disclosureLabel?: string | null;
  category: { id: string; name: string; slug: string };
  provider: {
    id: string;
    businessName: string;
    city?: string | null;
    state?: string | null;
    verificationStatus: string;
    avgRating: number;
    reviewCount: number;
    slaComplianceRate: number;
    experienceYears?: number;
    qualifications?: string[];
  };
  reviews?: {
    id: string;
    overallRating: number;
    workQuality: number;
    punctuality: number;
    comment?: string | null;
    buyer?: { name: string };
    createdAt: string;
  }[];
}

export default function ServiceMarketplace() {
  const { id } = useParams<{ id?: string }>();
  useSeo({
    title: "Commercial & Industrial Services Marketplace",
    description: "Book verified installation engineers, preventive AMC, machinery repair, calibration, and turnkey commissioning across India.",
    canonical: id ? `/services/${id}` : "/services",
  });
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get("q") || "";
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [listings, setListings] = useState<ServiceListingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<ServiceListingItem | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareItems, setCompareItems] = useState<ServiceListingItem[]>([]);

  // Discovery filters
  const [q, setQ] = useState(initialQuery);
  const [categoryId, setCategoryId] = useState("");
  const [area, setArea] = useState("");
  const [pricingModel, setPricingModel] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  // Booking form state
  const [bookingType, setBookingType] = useState<"DIRECT" | "QUOTE_REQUEST" | "SITE_INSPECTION" | "INSTALLATION" | "AMC">("DIRECT");
  const [preferredDate, setPreferredDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [timeSlot, setTimeSlot] = useState("10:00 AM - 01:00 PM");
  const [street, setStreet] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [pincode, setPincode] = useState("");
  const [siteDetails, setSiteDetails] = useState("");
  const [bookingMsg, setBookingMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [submittingBooking, setSubmittingBooking] = useState(false);

  async function loadCatalog(overrides?: { q?: string; categoryId?: string; area?: string; pricingModel?: string; verifiedOnly?: boolean }) {
    const f = { q, categoryId, area, pricingModel, verifiedOnly, ...(overrides || {}) };
    setLoading(true);
    try {
      const [catRes, listRes] = await Promise.all([
        api.get<ServiceCategory[]>("/services/categories"),
        api.get<ServiceListingItem[]>("/services/listings", {
          params: {
            ...(f.q ? { q: f.q } : {}),
            ...(f.categoryId ? { categoryId: f.categoryId } : {}),
            ...(f.area ? { area: f.area } : {}),
            ...(f.pricingModel ? { pricingModel: f.pricingModel } : {}),
            ...(f.verifiedOnly ? { verifiedOnly: "1" } : {}),
          },
        }),
      ]);
      setCategories(Array.isArray(catRes.data) ? catRes.data : []);
      setListings(Array.isArray(listRes.data) ? listRes.data : []);
    } catch {
      setListings([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (id) {
      setLoading(true);
      api
        .get<ServiceListingItem>(`/services/listings/${id}`)
        .then((res) => setDetail(res.data))
        .catch(() => setDetail(null))
        .finally(() => setLoading(false));
    } else {
      setDetail(null);
      setQ(initialQuery);
      loadCatalog({ q: initialQuery });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, initialQuery]);

  async function runCompare(nextIds: string[]) {
    setCompareIds(nextIds);
    if (nextIds.length >= 2) {
      try {
        const res = await api.get<ServiceListingItem[]>("/services/compare", {
          params: { ids: nextIds.join(",") },
        });
        setCompareItems(Array.isArray(res.data) ? res.data : []);
      } catch {
        setCompareItems([]);
      }
    } else {
      setCompareItems([]);
    }
  }

  async function handleBookService(e: React.FormEvent) {
    e.preventDefault();
    setBookingMsg(null);
    if (!user) {
      navigate("/login");
      return;
    }
    if (!detail) return;
    setSubmittingBooking(true);
    try {
      const res = await api.post("/services/bookings", {
        serviceListingId: detail.id,
        bookingType,
        preferredDate: new Date(preferredDate).toISOString(),
        timeSlot,
        serviceAddress: { street, city, state: stateName, pincode },
        siteDetails,
      });
      setBookingMsg({
        text: `Booked cleanly! Booking ${res.data?.booking?.bookingNumber} · Work Order ${res.data?.workOrder?.workOrderNumber}. Track in Buyer Dashboard → Services.`,
      });
      setSiteDetails("");
    } catch (err: any) {
      setBookingMsg({
        text: err?.response?.data?.error || "Could not submit service booking.",
        isError: true,
      });
    } finally {
      setSubmittingBooking(false);
    }
  }

  if (id) {
    if (loading) return <div className="max-w-5xl mx-auto px-4 py-12 text-sm text-gray-400">Loading service details…</div>;
    if (!detail) {
      return (
        <div className="max-w-5xl mx-auto px-4 py-12 text-center">
          <p className="text-gray-500 mb-4">Service listing not found.</p>
          <Link to="/services" className="btn-primary text-xs">Browse All Services</Link>
        </div>
      );
    }

    return (
      <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        <button
          type="button"
          onClick={() => navigate("/services")}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue hover:underline"
        >
          <ArrowLeft size={14} /> Back to Services Directory
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-5">
            <div className="card p-6 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue font-semibold">
                  {detail.category?.name}
                </span>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-gray-100 dark:bg-slate-800 font-semibold">
                  {detail.pricingModel}
                </span>
                {detail.provider.verificationStatus === "VERIFIED" && (
                  <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                    <ShieldCheck size={12} /> Verified Provider
                  </span>
                )}
              </div>

              <SeoStructuredData
                id={`service-${detail.id}`}
                schema={{
                  "@context": "https://schema.org",
                  "@type": "Service",
                  name: detail.title,
                  description: detail.description,
                  provider: { "@type": "LocalBusiness", name: detail.provider.businessName, areaServed: detail.serviceAreas?.join(", ") || "India" },
                  offers: { "@type": "Offer", priceCurrency: "INR", price: detail.basePrice },
                }}
              />
              <h1 className="text-2xl font-extrabold text-gray-900 dark:text-white">{detail.title}</h1>
              <p className="text-sm text-gray-600 dark:text-slate-300 whitespace-pre-line">{detail.description}</p>

              <div className="p-4 rounded-xl bg-gray-50 dark:bg-slate-800/60 border border-gray-200 dark:border-slate-700 space-y-2">
                <h2 className="text-sm font-bold flex items-center gap-1.5">
                  <Wrench size={14} className="text-brand-blue" /> Scope of Work
                </h2>
                <p className="text-xs text-gray-600 dark:text-slate-300 whitespace-pre-line">{detail.scopeOfWork}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/20">
                  <p className="font-bold text-emerald-700 dark:text-emerald-300 mb-1.5">Included Activities</p>
                  {detail.inclusions.length ? (
                    <ul className="list-disc pl-4 space-y-1">
                      {detail.inclusions.map((inc, i) => <li key={i}>{inc}</li>)}
                    </ul>
                  ) : (
                    <p className="text-gray-500">Standard inspection & execution as scoped.</p>
                  )}
                </div>
                <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20">
                  <p className="font-bold text-amber-800 dark:text-amber-300 mb-1.5">Exclusions & Requirements</p>
                  {detail.exclusions.length ? (
                    <ul className="list-disc pl-4 space-y-1">
                      {detail.exclusions.map((exc, i) => <li key={i}>{exc}</li>)}
                    </ul>
                  ) : (
                    <p className="text-gray-500">{detail.customerRequirements || "Site access & utilities required."}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-gray-100 dark:border-slate-800">
                <div>
                  <span className="text-gray-400 block">Provider</span>
                  <span className="font-semibold">{detail.provider.businessName}</span>
                </div>
                <div>
                  <span className="text-gray-400 block">Rating / SLA</span>
                  <span className="font-semibold inline-flex items-center gap-1">
                    <Star size={12} className="text-amber-500" /> {detail.provider.avgRating.toFixed(1)} · {detail.provider.slaComplianceRate}% SLA
                  </span>
                </div>
                <div>
                  <span className="text-gray-400 block">Warranty</span>
                  <span className="font-semibold">{detail.warrantyDays ?? 30} days</span>
                </div>
                <div>
                  <span className="text-gray-400 block">Est. Duration</span>
                  <span className="font-semibold inline-flex items-center gap-1">
                    <Clock size={12} /> {detail.estimatedDurationMins ?? 120} mins
                  </span>
                </div>
              </div>
            </div>

            <div className="card p-5 space-y-3">
              <h2 className="text-sm font-bold">Verified Customer Service Reviews ({detail.reviews?.length || 0})</h2>
              {detail.reviews && detail.reviews.length > 0 ? (
                detail.reviews.map((rev) => (
                  <div key={rev.id} className="p-3 rounded-xl border border-gray-100 dark:border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between font-semibold">
                      <span>{rev.buyer?.name || "Verified Customer"}</span>
                      <span className="text-amber-500">★ {rev.overallRating.toFixed(1)} / 5</span>
                    </div>
                    <p className="text-gray-500">Work Quality: {rev.workQuality}/5 · Punctuality: {rev.punctuality}/5</p>
                    {rev.comment && <p className="text-gray-700 dark:text-slate-300">{rev.comment}</p>}
                  </div>
                ))
              ) : (
                <p className="text-xs text-gray-400">No service reviews yet — verified customers can review after completion.</p>
              )}
            </div>
          </div>

          <div className="card p-5 space-y-4 h-fit">
            <div className="border-b border-gray-100 dark:border-slate-800 pb-3">
              <span className="text-xs text-gray-400">Base Price ({detail.pricingModel})</span>
              <div className="text-2xl font-black text-brand-blue">₹{detail.basePrice.toLocaleString("en-IN")}</div>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {detail.cancellationPolicy || "Free cancellation up to 24h before appointment."}
              </p>
            </div>

            <form onSubmit={handleBookService} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Booking Mode</label>
                <select
                  value={bookingType}
                  onChange={(e) => setBookingType(e.target.value as any)}
                  className="input-glass w-full"
                >
                  <option value="DIRECT">Direct Service Booking</option>
                  <option value="QUOTE_REQUEST">Request Custom Quotation</option>
                  <option value="SITE_INSPECTION">Book Site Inspection</option>
                  <option value="INSTALLATION">Machinery / Product Installation</option>
                  <option value="AMC">AMC Assessment</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold block mb-1">Preferred Date</label>
                  <input type="date" value={preferredDate} onChange={(e) => setPreferredDate(e.target.value)} className="input-glass w-full" required />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Time Slot</label>
                  <select value={timeSlot} onChange={(e) => setTimeSlot(e.target.value)} className="input-glass w-full">
                    {(detail.availabilityJson?.slots?.length
                      ? detail.availabilityJson.slots
                      : ["09:00 AM - 12:00 PM", "10:00 AM - 01:00 PM", "02:00 PM - 05:00 PM", "05:00 PM - 08:00 PM"]
                    ).map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <input placeholder="Site Street / Industrial Area" value={street} onChange={(e) => setStreet(e.target.value)} className="input-glass w-full" required />
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="City" value={city} onChange={(e) => setCity(e.target.value)} className="input-glass w-full" required />
                <input placeholder="State" value={stateName} onChange={(e) => setStateName(e.target.value)} className="input-glass w-full" required />
              </div>
              <input placeholder="6-digit Pincode" value={pincode} onChange={(e) => setPincode(e.target.value)} pattern="\d{6}" className="input-glass w-full" required />
              <textarea placeholder="Site notes, machine model or scope requirements..." value={siteDetails} onChange={(e) => setSiteDetails(e.target.value)} rows={3} className="input-glass w-full" />

              {bookingMsg && (
                <div className={`p-2.5 rounded-lg flex items-start gap-2 ${bookingMsg.isError ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
                  {bookingMsg.isError ? <AlertCircle size={14} className="shrink-0 mt-0.5" /> : <CheckCircle2 size={14} className="shrink-0 mt-0.5" />}
                  <span>{bookingMsg.text}</span>
                </div>
              )}

              <button type="submit" disabled={submittingBooking} className="btn-primary w-full py-2.5 font-bold">
                {submittingBooking ? "Submitting Booking…" : bookingType === "QUOTE_REQUEST" ? "Request Formal Service Quote" : "Confirm Service Booking"}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
      <div className="relative overflow-hidden rounded-3xl bg-[#0D1B34] text-white p-6 sm:p-8 shadow-md border border-slate-200/20">
        <ServicesBackground className="absolute inset-0 w-full h-full" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-300">
              <Wrench size={14} /> BharathMart Commercial Services Engine
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1.5">
              Industrial Installation, Maintenance, Engineering &amp; Professional Services
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 mt-1.5 max-w-2xl">
              Discover verified providers, compare pricing &amp; SLA compliance, book site inspections or fixed-rate services, and manage AMC contracts in one place.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link to="/book-service" className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-semibold text-xs transition">
              Technopac OEM Desk
            </Link>
            <Link to="/dashboard/seller?tab=services" className="px-4 py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs shadow-sm transition">
              Offer Services
            </Link>
          </div>
        </div>
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadCatalog();
        }}
        className="card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs"
      >
        <div className="relative lg:col-span-2">
          <Search size={14} className="absolute left-3 top-2.5 text-gray-400" />
          <input
            placeholder="Search installation, AMC, PLC, fabrication..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="input-glass w-full pl-8"
          />
        </div>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="input-glass">
          <option value="">All Service Categories ({categories.length})</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <div className="relative">
          <MapPin size={14} className="absolute left-3 top-2.5 text-gray-400" />
          <input placeholder="City / State" value={area} onChange={(e) => setArea(e.target.value)} className="input-glass w-full pl-8" />
        </div>
        <select value={pricingModel} onChange={(e) => setPricingModel(e.target.value)} className="input-glass">
          <option value="">All Pricing Models</option>
          <option value="FIXED">Fixed Price</option>
          <option value="HOURLY">Hourly</option>
          <option value="PER_VISIT">Per Visit</option>
          <option value="INSPECTION_FEE">Inspection Fee</option>
          <option value="MILESTONE">Milestone</option>
          <option value="RECURRING">Recurring / AMC</option>
          <option value="CUSTOM_QUOTE">Custom Quote</option>
        </select>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 cursor-pointer font-medium">
            <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} />
            Verified
          </label>
          <button type="submit" className="btn-primary flex-1 py-2">Filter</button>
        </div>
      </form>

      {/* Compare bar + single selection feedback */}
      {compareIds.length === 1 && (
        <div className="card p-3.5 border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-brand-blue dark:text-blue-300 flex items-center gap-1.5">
            <Scale size={14} /> 1 provider selected — select 1 more service to compare pricing &amp; SLA side-by-side.
          </span>
          <button type="button" onClick={() => runCompare([])} className="text-red-600 font-semibold hover:underline">
            Clear
          </button>
        </div>
      )}
      {compareItems.length >= 2 && (
        <div className="card p-4 border-brand-blue/30 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-1.5"><Scale size={14} /> Provider & Pricing Comparison</h2>
            <button type="button" onClick={() => runCompare([])} className="text-xs text-brand-red hover:underline">Clear</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-200 dark:border-slate-700 text-left text-gray-400">
                  <th className="py-1.5 pr-3">Service</th>
                  <th className="py-1.5 pr-3">Provider</th>
                  <th className="py-1.5 pr-3">Pricing</th>
                  <th className="py-1.5 pr-3">Rating / SLA</th>
                  <th className="py-1.5">Warranty</th>
                </tr>
              </thead>
              <tbody>
                {compareItems.map((c) => (
                  <tr key={c.id} className="border-b border-gray-100 dark:border-slate-800">
                    <td className="py-2 pr-3 font-semibold">{c.title}</td>
                    <td className="py-2 pr-3">{c.provider.businessName}</td>
                    <td className="py-2 pr-3 font-bold text-brand-blue">₹{c.basePrice.toLocaleString("en-IN")} ({c.pricingModel})</td>
                    <td className="py-2 pr-3">★ {c.provider.avgRating.toFixed(1)} · {c.provider.slaComplianceRate}%</td>
                    <td className="py-2">{c.warrantyDays ?? 30} days</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Results grid */}
      {loading ? (
        <CardGridSkeleton count={6} colsClass="grid-cols-1 md:grid-cols-2 lg:grid-cols-3" />
      ) : listings.length === 0 ? (
        <EmptyState
          icon={<Wrench size={22} />}
          title="No service listings matched your filter criteria"
          description={`Sellers and providers can publish services from Seller Hub -> Services & Work Orders across ${categories.length} categories.`}
          action={
            <button
              type="button"
              onClick={() => {
                setQ("");
                setCategoryId("");
                setArea("");
                setPricingModel("");
                setVerifiedOnly(false);
                void loadCatalog({ q: "", categoryId: "", area: "", pricingModel: "", verifiedOnly: false });
              }}
              className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold"
            >
              Reset Service Filters
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {listings.map((item) => {
            const isCompared = compareIds.includes(item.id);
            return (
              <div key={item.id} className="card p-5 flex flex-col justify-between gap-4 hover:border-brand-blue/40 transition">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue font-semibold">
                      {item.category?.name}
                    </span>
                    {item.isSponsoredDisplay && (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold border border-amber-400/30">
                        <Sparkles size={10} /> {item.disclosureLabel || "Sponsored Service"}
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-base text-gray-900 dark:text-white line-clamp-2">{item.title}</h3>
                  <p className="text-xs text-gray-500 line-clamp-2">{item.description}</p>
                  <div className="text-xs text-gray-600 dark:text-slate-300 flex items-center gap-2 pt-1">
                    <span className="font-semibold">{item.provider.businessName}</span>
                    {item.provider.verificationStatus === "VERIFIED" && (
                      <ShieldCheck size={13} className="text-emerald-600" aria-label="Verified Service Provider" />
                    )}
                    <span className="text-amber-500 font-semibold">★ {item.provider.avgRating.toFixed(1)}</span>
                  </div>
                  <p className="text-[11px] text-gray-400 flex items-center gap-1">
                    <MapPin size={11} /> {item.serviceAreas.slice(0, 3).join(", ")}
                  </p>
                </div>

                <div className="pt-3 border-t border-gray-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-lg font-black text-brand-blue">₹{item.basePrice.toLocaleString("en-IN")}</div>
                    <span className="text-[10px] uppercase text-gray-400">{item.pricingModel}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => runCompare(isCompared ? compareIds.filter((x) => x !== item.id) : [...compareIds, item.id].slice(-4))}
                      className={`text-xs px-2.5 py-1.5 rounded-lg border ${isCompared ? "border-brand-blue bg-brand-blue/10 text-brand-blue font-semibold" : "border-gray-200 dark:border-slate-700"}`}
                    >
                      {isCompared ? "Comparing" : "Compare"}
                    </button>
                    <Link to={`/services/${item.id}`} className="btn-primary text-xs px-3 py-1.5 flex items-center gap-1">
                      <Calendar size={12} /> Book / Quote
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
