import { Link } from "react-router-dom";
import { Landmark } from "lucide-react";
import EnterpriseVideoBackground from "./EnterpriseVideoBackground";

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
    <section className="max-w-7xl mx-auto px-4 py-10">
      {/* Vivid high-clarity pan-India aerial skyline video matching BharathMart's hub network */}
      <div className="relative overflow-hidden rounded-3xl shadow-2xl ring-1 ring-white/20 min-h-[420px] sm:min-h-[460px] bg-[#070b1a]">
        <EnterpriseVideoBackground
          src="/videos/top-cities-bg.mp4"
          poster="/media/top-cities-poster.jpg"
          texture="none"
          vignette="bharath-cities"
          videoOpacity={0.9}
          priority="deferred"
          className="absolute inset-0 w-full h-full rounded-3xl"
        >
          {/* Soft Saffron-Gold glow matching BharathMart Commerce Arc */}
          <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[#FF9900]/18 blur-3xl pointer-events-none" />
          {/* Emerald Trust accent glow, bottom-right */}
          <div className="absolute -bottom-24 -right-16 w-80 h-80 rounded-full bg-emerald-500/18 blur-3xl pointer-events-none" />
        </EnterpriseVideoBackground>

        <div className="relative z-10 px-4 py-10 sm:px-8 sm:py-12">
          <span className="inline-block text-[11px] font-semibold tracking-wide uppercase text-white/80 bg-white/10 backdrop-blur-sm border border-white/20 rounded-full px-3 py-1 mb-3">
            Pan-India Network
          </span>
          <h2 className="font-display font-bold text-2xl sm:text-3xl mb-1 text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]">
            Find Suppliers From Top Cities
          </h2>
          <p className="text-white/80 text-sm mb-6 max-w-md drop-shadow-[0_1px_6px_rgba(0,0,0,0.4)]">
            Connect with verified manufacturers and traders across India's biggest business hubs.
          </p>
          <div className="w-14 h-1.5 rounded-full bg-hero-gradient mb-8 shadow-[0_0_12px_rgba(108,62,201,0.6)]" />

          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-4">
            {cities.map((city, i) => (
              <Link
                key={city.slug}
                to={`/suppliers?city=${encodeURIComponent(city.name)}`}
                style={{ animationDelay: `${i * 40}ms` }}
                className="relative bg-white/15 backdrop-blur-md border border-white/25 rounded-2xl shadow-[0_8px_24px_rgba(0,0,0,0.18)] animate-fade-in-up flex flex-col items-center gap-2 py-5 text-center group hover:-translate-y-1 hover:scale-[1.03] hover:bg-white/25 hover:border-white/40 hover:shadow-[0_16px_36px_rgba(0,0,0,0.28)] transition-all duration-300"
              >
                <div className="w-11 h-11 rounded-full bg-white/25 flex items-center justify-center text-white group-hover:bg-brand-yellow group-hover:text-brand-blue transition-colors duration-200">
                  <Landmark size={20} />
                </div>
                <span className="text-sm font-semibold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.5)]">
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
