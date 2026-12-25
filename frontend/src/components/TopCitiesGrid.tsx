import { Link } from "react-router-dom";
import { MapPin, Building2, ArrowRight } from "lucide-react";

export interface TopCityItem {
  name: string;
  slug: string;
  badge: string;
  code: string;
}

export const DEFAULT_TOP_CITIES: TopCityItem[] = [
  { name: "Delhi", slug: "delhi", badge: "OEM & Packaging Hub", code: "DL" },
  { name: "Bengaluru", slug: "bengaluru", badge: "Robotics & Industrial", code: "BLR" },
  { name: "Mumbai", slug: "mumbai", badge: "Export & Supply Chain", code: "BOM" },
  { name: "Chennai", slug: "chennai", badge: "Machinery & Pharma", code: "MAA" },
  { name: "Coimbatore", slug: "coimbatore", badge: "Automation & Spares HQ", code: "CJB" },
  { name: "Ahmedabad", slug: "ahmedabad", badge: "Chemicals & Textiles", code: "AMD" },
  { name: "Pune", slug: "pune", badge: "Auto & Manufacturing", code: "PNQ" },
  { name: "Hyderabad", slug: "hyderabad", badge: "Life Sciences & Bulk", code: "HYD" },
  { name: "Kolkata", slug: "kolkata", badge: "East Trade Corridor", code: "CCU" },
  { name: "Jaipur", slug: "jaipur", badge: "Engineering & Marble", code: "JAI" },
  { name: "Surat", slug: "surat", badge: "Textiles & Diamond", code: "STV" },
  { name: "Rajkot", badge: "CNC & Hardware Tools", slug: "rajkot", code: "RAJ" },
];

export default function TopCitiesGrid() {
  return (
    <section className="relative overflow-hidden py-14 sm:py-16 text-white bg-[#0B1736] rounded-3xl border border-white/15 shadow-[0_24px_64px_rgba(11,23,54,0.35)]">
      {/* Crisp Generated Industrial Trade & Port Corridor Photography (zero <video> elements) */}
      <img
        src="/images/backgrounds/top-cities-skyline.jpg"
        alt=""
        loading="eager"
        decoding="async"
        className="absolute inset-0 w-full h-full object-cover object-center opacity-70"
        aria-hidden="true"
      />
      <div
        className="absolute inset-0 bg-gradient-to-br from-[#08122E]/85 via-[#171B4A]/70 to-[#08122E]/85"
        style={{
          background:
            "linear-gradient(135deg, rgba(8,18,46,0.82) 0%, rgba(23,27,74,0.68) 50%, rgba(8,18,46,0.88) 100%)",
        }}
        aria-hidden="true"
      />

      <div className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 lg:px-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#FFC93C] mb-2">
              <MapPin size={13} />
              <span>Pan-India Industrial Clusters</span>
            </span>
            <h2 className="font-display font-extrabold text-2xl sm:text-3xl text-white drop-shadow-sm">
              Find Suppliers From Top Cities
            </h2>
            <p className="text-xs sm:text-sm text-slate-200 mt-1">
              Discover GST-verified manufacturers, regional dealers, and field service technicians near your plant.
            </p>
          </div>
          <Link
            to="/suppliers"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-xs font-semibold text-white backdrop-blur-md shrink-0 transition"
          >
            <span>Browse All Cities</span>
            <ArrowRight size={14} />
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
          {DEFAULT_TOP_CITIES.map((city) => (
            <Link
              key={city.slug}
              to={`/suppliers?city=${encodeURIComponent(city.name)}`}
              className="group rounded-2xl bg-slate-950/55 hover:bg-slate-900/75 backdrop-blur-md border border-white/25 ring-1 ring-white/10 p-4 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-[#FF9933]/60 hover:shadow-[0_14px_30px_rgba(0,0,0,0.35)]"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="w-9 h-9 rounded-xl bg-white/20 border border-white/30 flex items-center justify-center font-display font-bold text-xs text-white">
                  {city.code}
                </span>
                <Building2 size={15} className="text-white/70 group-hover:text-[#FFC93C] transition-colors" />
              </div>
              <div>
                <div className="font-display font-bold text-sm text-white group-hover:text-[#FFC93C] transition-colors">
                  {city.name}
                </div>
                <div className="text-[11px] text-slate-200/90 mt-0.5 line-clamp-1">{city.badge}</div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
