interface BrandLogo {
  name: string;
  imageUrl?: string;
}

interface TrustedBrandsStripProps {
  logos?: BrandLogo[];
}

const DEFAULT_LOGOS: BrandLogo[] = [
  { name: "Amul" },
  { name: "Britannia" },
  { name: "Nestlé" },
  { name: "ITC" },
  { name: "P&G" },
  { name: "Nandini" },
  { name: "Mother Dairy" },
  { name: "Himalaya" },
  { name: "Sika" },
  { name: "Glenmark" },
  { name: "Tata Steel" },
  { name: "Havells" },
  { name: "Asian Paints" },
  { name: "Cipla" },
];

/** A single logo chip: white rounded rectangle with the brand's initials/wordmark. */
function LogoChip({ logo }: { logo: BrandLogo }) {
  return (
    <div
      className="shrink-0 flex items-center justify-center bg-white dark:bg-dark-surface2 rounded-xl shadow-glass-sm
                 px-5 h-14 md:h-16 md:px-7 mx-2.5 md:mx-3"
      aria-hidden="true"
    >
      {logo.imageUrl ? (
        <img src={logo.imageUrl} alt={logo.name} className="max-h-8 md:max-h-9 w-auto object-contain" />
      ) : (
        <span className="font-display font-bold text-brand-text/80 text-sm md:text-base whitespace-nowrap tracking-tight">
          {logo.name}
        </span>
      )}
    </div>
  );
}

export default function TrustedBrandsStrip({ logos = DEFAULT_LOGOS }: TrustedBrandsStripProps) {
  return (
    <section className="relative overflow-hidden">
      {/* Was crossfading random unrelated stock photos pulled from picsum.photos —
          different (and sometimes off-brand) on every load, and a hard external
          dependency. Replaced with a static brand-toned gradient + soft glow that
          matches the rest of the page's blue/purple identity, no network risk. */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#0B0E1A] via-[#141B3A] to-[#1A3FA0]/40">
        <div className="absolute -left-20 -top-20 w-80 h-80 rounded-full bg-brand-blue/25 blur-3xl" />
        <div className="absolute -right-20 -bottom-20 w-80 h-80 rounded-full bg-brand-purple/25 blur-3xl" />
      </div>

      <div className="relative w-full max-w-full px-4 sm:px-6 lg:px-8 py-10 md:py-14">
        {/* Dark glass panel */}
        <div className="relative bg-black/40 backdrop-blur-md rounded-3xl border border-white/10 ring-1 ring-white/10 shadow-glass-lg py-7 md:py-9 overflow-hidden">
          <p className="text-center text-white/70 text-xs md:text-sm font-semibold tracking-[0.15em] uppercase mb-5">
            Trusted by leading brands
          </p>

          <div className="brands-marquee-mask">
            <div className="brands-marquee-track">
              {[...logos, ...logos].map((logo, i) => (
                <LogoChip key={`${logo.name}-${i}`} logo={logo} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
