import { Link } from "react-router-dom";
import { PromoBanner as PromoBannerType } from "../types";

export default function PromoBanner({ banner }: { banner: PromoBannerType }) {
  return (
    <div className="relative bg-hero-gradient rounded-3xl p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-6 text-white overflow-hidden shadow-glass-lg">
      <div className="decor-blob w-56 h-56 bg-white/15 -right-16 -top-16" />
      <div className="absolute inset-x-0 top-0 h-1/2 bg-glass-sheen-soft pointer-events-none" />

      <div className="relative flex-1">
        <h3 className="font-display font-bold text-xl md:text-2xl">{banner.title}</h3>
        {banner.subtitle && <p className="text-white/80 text-sm mt-1.5 max-w-lg">{banner.subtitle}</p>}
        {banner.badges.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {banner.badges.map((b) => (
              <span
                key={b}
                className="text-[11px] font-semibold bg-white/20 backdrop-blur-sm border border-white/30 rounded-full px-2.5 py-1"
              >
                {b}
              </span>
            ))}
          </div>
        )}
        {banner.ctaText && banner.ctaLink && (
          <Link
            to={banner.ctaLink}
            className="relative inline-flex bg-white/90 backdrop-blur-md text-brand-purple font-semibold px-5 py-2.5 rounded-xl mt-5 ring-1 ring-white/60 shadow-glass-sm hover:-translate-y-0.5 hover:shadow-glass transition-all duration-200"
          >
            {banner.ctaText}
          </Link>
        )}
      </div>

      {banner.imageUrl && (
        <div className="relative shrink-0 w-full md:w-48 h-32 md:h-32 rounded-2xl overflow-hidden ring-1 ring-white/30">
          <img src={banner.imageUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
        </div>
      )}
    </div>
  );
}
