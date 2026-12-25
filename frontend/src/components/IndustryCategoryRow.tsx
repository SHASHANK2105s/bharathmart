import { Link } from "react-router-dom";
import { Category } from "../types";

export default function IndustryCategoryRow({ industry }: { industry: Category }) {
  const subcategories = industry.children ?? [];
  if (subcategories.length === 0) return null;

  return (
    <section className="max-w-7xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-5">
        <h2 className="font-display font-bold text-lg text-white">{industry.name}</h2>
        <Link to={`/category/${industry.slug}`} className="text-xs font-semibold text-white/80 hover:text-white hover:underline shrink-0">
          View all
        </Link>
      </div>
      {/* flex-wrap with fixed-width cards instead of a fixed grid-cols-6, so a
          single subcategory doesn't leave 5 empty columns of blank space */}
      <div className="flex flex-wrap gap-4">
        {subcategories.map((sub) => (
          <Link
            key={sub.id}
            to={`/category/${sub.slug}`}
            className="card overflow-hidden group hover:-translate-y-0.5 hover:shadow-glass transition-all duration-200 w-40 sm:w-44 bg-white/90 backdrop-blur-md"
          >
            <div className="aspect-[4/3] w-full overflow-hidden bg-white/40">
              {sub.imageUrl ? (
                <img
                  src={sub.imageUrl}
                  alt={sub.name}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-brand-blue/40 text-xs">{sub.name}</div>
              )}
            </div>
            <p className="text-xs font-medium text-brand-text dark:text-dark-text px-2 py-2 line-clamp-2">{sub.name}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
