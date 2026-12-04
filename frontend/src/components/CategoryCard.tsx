import { Link } from "react-router-dom";
import { Layers, ArrowRight } from "lucide-react";
import { Category } from "../types";
import { getCategoryFallbackImage } from "../utils/productImage";

const BADGE_COLORS = [
  "from-cyan-500 to-blue-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
  "from-purple-500 to-indigo-600",
  "from-rose-500 to-pink-600",
];

export default function CategoryCard({ category, index }: { category: Category; index: number }) {
  const gradient = BADGE_COLORS[index % BADGE_COLORS.length];
  const image = category.imageUrl || getCategoryFallbackImage(category.name);

  return (
    <Link
      to={`/category/${category.slug}`}
      className="group relative rounded-2xl overflow-hidden bg-slate-900/90 border border-white/10 hover:border-cyan-400/60 p-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_28px_rgba(6,182,212,0.25)] flex flex-col items-center text-center select-none"
    >
      {/* Category Image Orb with Gradient Ring & Mirror Glow */}
      <div className="relative mb-3">
        <div
          className={`w-16 h-16 rounded-2xl bg-gradient-to-br ${gradient} p-0.5 shadow-lg group-hover:scale-105 transition-transform duration-300 overflow-hidden relative`}
        >
          {image ? (
            <img
              src={image}
              alt={category.name}
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none";
              }}
              className="w-full h-full object-cover rounded-[14px] filter brightness-95"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-white bg-slate-950/40 rounded-[14px]">
              <Layers size={24} />
            </div>
          )}
        </div>

        {/* Ambient Ring Glow */}
        <div className={`absolute -inset-1 rounded-2xl bg-gradient-to-br ${gradient} opacity-20 blur-md group-hover:opacity-40 transition-opacity pointer-events-none`} />
      </div>

      {/* Category Name (Crisp, High Contrast) */}
      <span className="text-xs font-bold text-white group-hover:text-cyan-300 transition-colors line-clamp-2 w-full leading-tight">
        {category.name}
      </span>

      {/* Subtle Explore Indicator */}
      <span className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-400 opacity-80 group-hover:opacity-100 transition-opacity">
        <span>Explore</span>
        <ArrowRight size={10} className="group-hover:translate-x-0.5 transition-transform" />
      </span>
    </Link>
  );
}
