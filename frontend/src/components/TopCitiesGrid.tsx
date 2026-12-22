import { Link } from "react-router-dom";
import { Landmark } from "lucide-react";
import { SectionBackground } from "./backgrounds/MarketplaceBackgrounds";

export interface City {
  name: string;
  slug: string;
}

export const DEFAULT_TOP_CITIES: City[] = [
  { name: "Delhi", slug: "delhi" },
  { name: "Bengaluru", slug: "bengaluru" },
  { name: "Chennai", slug: "chennai" },
  { name: "Mumbai", slug: "mumbai" },
  { name: "Ahmedabad", slug: "ahmedabad" },
  { name: "Kolkata", slug: "kolkata" },
  { name: "Pune", slug: "pune" },
  { name: "Surat", slug: "surat" },
  { name: "Jaipur", slug: "jaipur" },
  { name: "Hyderabad", slug: "hyderabad" },
];

export default function TopCitiesGrid({ cities = DEFAULT_TOP_CITIES }: { cities?: City[] }) {
  return (
    <section className="w-full py-2">
      <div className="relative overflow-hidden rounded-2xl shadow-md border border-slate-200/20 bg-[#0A1628]">
        <SectionBackground
          variant="hub"
          overlay="navy"
          priority="deferred"
          className="absolute inset-0 w-full h-full rounded-2xl"
        />

        <div className="relative z-10 px-5 py-8 sm:px-8 sm:py-10">
          <span className="inline-block text-[11px] font-semibold tracking-wide uppercase text-orange-300 bg-white/10 border border-white/15 rounded-full px-3 py-1 mb-2.5">
            Pan-India Network
          </span>
          <h2 className="font-display font-bold text-xl sm:text-2xl mb-1 text-white">
            Find Suppliers From Top Cities
          </h2>
          <p className="text-slate-300 text-xs sm:text-sm mb-6 max-w-lg">
            Connect with verified manufacturers, wholesalers, and service hubs across India&apos;s biggest industrial centres.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 sm:gap-4">
            {cities.map((city) => (
              <Link
                key={city.slug}
                to={`/suppliers?city=${encodeURIComponent(city.name)}`}
                className="relative bg-slate-900/75 border border-white/15 rounded-xl shadow-sm flex flex-col items-center gap-2 py-4 px-2 text-center group hover:-translate-y-0.5 hover:bg-slate-800/85 hover:border-[#F97316]/60 transition-all duration-200"
              >
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white group-hover:bg-[#F97316] group-hover:text-white transition-colors duration-200">
                  <Landmark size={18} />
                </div>
                <span className="text-xs sm:text-sm font-semibold text-white">
                  {city.name}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
