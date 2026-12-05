import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Star, BadgeCheck, MapPin } from "lucide-react";
import { api } from "../api/client";
import { SellerProfile } from "../types";
import { DEFAULT_TOP_CITIES } from "../components/TopCitiesGrid";
import AIRequirementBuilder from "../components/AIRequirementBuilder";
import { useSeo } from "../utils/useSeo";

export default function Suppliers() {
  const [searchParams, setSearchParams] = useSearchParams();
  const city = searchParams.get("city") || "";
  const [sellers, setSellers] = useState<SellerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  useSeo({
    title: city ? `Verified Manufacturers & Suppliers in ${city} — BharathMart` : "Verified Indian Manufacturers & Wholesale Suppliers — BharathMart",
    description: "Connect directly with verified B2B manufacturers, OEM machinery suppliers, and wholesale exporters across India.",
  });

  useEffect(() => {
    setLoading(true);
    api
      .get("/sellers", { params: city ? { city } : undefined })
      .then((res) => setSellers(res.data))
      .finally(() => setLoading(false));
  }, [city]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="font-bold text-xl mb-1">{city ? `Suppliers in ${city}` : "Find Suppliers"}</h1>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-6">{loading ? "Loading…" : `${sellers.length} suppliers found`}</p>

      {/* AI upgrade package (v3): describe a requirement in plain language and get
          AI-matched suppliers, as an alternative to browsing/filtering by city below. */}
      <div className="mb-8">
        <AIRequirementBuilder />
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        <button
          onClick={() => setSearchParams({})}
          className={!city ? "tab-glass-active" : "tab-glass"}
        >
          All Cities
        </button>
        {DEFAULT_TOP_CITIES.map((c) => (
          <button
            key={c.slug}
            onClick={() => setSearchParams({ city: c.name })}
            className={city === c.name ? "tab-glass-active" : "tab-glass"}
          >
            {c.name}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {sellers.map((s) => (
          <Link key={s.id} to={`/sellers/${s.id}`} className="card p-4 hover:-translate-y-0.5 hover:shadow-glass transition-all duration-200">
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold text-sm text-brand-text dark:text-dark-text">{s.companyName}</p>
              {s.verificationStatus === "VERIFIED" && <BadgeCheck size={16} className="text-brand-blue shrink-0" />}
            </div>
            <p className="text-xs text-gray-500 dark:text-dark-textMuted flex items-center gap-1 mt-1">
              <MapPin size={12} /> {s.city}
              {s.state ? `, ${s.state}` : ""}
            </p>
            <p className="text-xs text-gray-500 dark:text-dark-textMuted flex items-center gap-1 mt-1.5">
              <Star size={12} fill="#FFC93C" color="#FFC93C" /> {s.rating.toFixed(1)}
            </p>
          </Link>
        ))}
        {!loading && sellers.length === 0 && (
          <p className="text-sm text-gray-400 col-span-full">No suppliers found for this city yet.</p>
        )}
      </div>
    </div>
  );
}
