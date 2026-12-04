import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

/**
 * Cinematic, full-bleed brand statement section.
 * Motion is built entirely from CSS (a slow glowing beam sweep + drifting
 * outline shapes) rather than photo crossfades, so it reads as continuous
 * ambient motion instead of a slideshow. Reuses the app's own brand-blue /
 * brand-purple gradient so the dark moment still feels like TechnoMart,
 * not a bolted-on template.
 */
export default function BrandShowcase() {
  return (
    <section className="relative overflow-hidden bg-[#0B0E1A] py-20 md:py-28">
      {/* Ambient background layers */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="showcase-beam" />
        <div className="showcase-shape w-14 h-14 border-brand-blue/30 left-[12%] top-[18%]" style={{ animationDelay: "0s" }} />
        <div className="showcase-shape w-9 h-9 border-brand-purple/30 left-[78%] top-[22%]" style={{ animationDelay: "-4s" }} />
        <div className="showcase-shape w-20 h-20 border-white/10 left-[85%] top-[60%]" style={{ animationDelay: "-9s" }} />
        <div className="showcase-shape w-10 h-10 border-brand-blue/20 left-[6%] top-[70%]" style={{ animationDelay: "-13s" }} />
        <div className="showcase-diagonal" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0E1A] via-transparent to-[#0B0E1A]/60" />
      </div>

      <div className="relative max-w-5xl mx-auto px-4 text-center">
        <p className="text-blue-300 text-xs md:text-sm font-semibold tracking-[0.2em] uppercase mb-6">
          Thinking Beyond Boundaries <span className="text-brand-purple mx-2">•</span> 25+ Years Legacy
          <span className="text-brand-purple mx-2">•</span> Coimbatore Engineering Hub
        </p>

        <h2 className="font-display font-extrabold text-white text-3xl sm:text-5xl md:text-6xl leading-[1.08] mb-6">
          PRECISION MACHINERY.
          <br />
          TURNKEY AUTOMATION.
          <br />
          <span className="bg-gradient-to-r from-blue-400 via-indigo-300 to-white bg-clip-text text-transparent">
            GLOBAL RELIABILITY.
          </span>
        </h2>

        <p className="text-white/70 max-w-2xl mx-auto mb-9 text-sm md:text-base leading-relaxed">
          From high-speed Vertical Form Fill Seal (VFFS) systems and precision powder blenders to sterile pharma bottling lines and robotic palletizing — Technopac delivers world-class packaging automation from our 50,000 sq ft Coimbatore manufacturing plant to over 10 countries.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-4">
          <Link
            to="/turnkey-solutions"
            className="btn-blue inline-flex items-center gap-2"
          >
            Explore Turnkey Plants <ArrowRight size={16} />
          </Link>
          <Link
            to="/post-requirement"
            className="px-6 py-3 rounded-xl font-semibold bg-white/10 hover:bg-white/20 text-white backdrop-blur-md border border-white/20 transition-all inline-flex items-center gap-2"
          >
            Request Machinery Quote
          </Link>
        </div>
      </div>
    </section>
  );
}
