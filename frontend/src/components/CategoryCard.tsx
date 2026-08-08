import { Link } from "react-router-dom";
import { Layers } from "lucide-react";
import { Category } from "../types";

const BADGE_COLORS = ["bg-brand-blue", "bg-brand-red", "bg-brand-yellow", "bg-brand-purple"];

export default function CategoryCard({ category, index }: { category: Category; index: number }) {
  const color = BADGE_COLORS[index % BADGE_COLORS.length];
  const isYellow = color === "bg-brand-yellow";

  return (
    <Link to={`/category/${category.slug}`} className="flex flex-col items-center gap-2 text-center group">
      <div
        className={`relative w-16 h-16 rounded-full ${color} flex items-center justify-center overflow-hidden ${
          isYellow ? "text-brand-text" : "text-white"
        } ring-1 ring-white/40 border border-white/30
        shadow-[0_8px_20px_rgba(31,36,48,0.18)]
        group-hover:scale-105 group-hover:shadow-[0_12px_28px_rgba(31,36,48,0.26)] transition-all duration-200`}
      >
        <span
          className="absolute inset-x-0 top-0 h-1/2 pointer-events-none"
          style={{ background: "linear-gradient(180deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 100%)" }}
        />
        <Layers size={26} className="relative z-10" />
      </div>
      <span className="text-xs font-medium text-brand-text w-20 line-clamp-2">{category.name}</span>
    </Link>
  );
}
