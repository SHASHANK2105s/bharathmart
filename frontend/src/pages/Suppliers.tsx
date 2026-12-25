import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Building2, Search, Sparkles, Scale, X } from "lucide-react";
import { api } from "../api/client";
import { SellerProfile } from "../types";
import { DEFAULT_TOP_CITIES } from "../components/TopCitiesGrid";
import AIRequirementBuilder from "../components/AIRequirementBuilder";
import { CardGridSkeleton, EmptyState, PageHeader, SupplierCard, SurfaceCard } from "../components/ui";
import { useSeo } from "../utils/useSeo";

export default function Suppliers() {
  const [searchParams, setSearchParams] = useSearchParams();
  const city = searchParams.get("city") || "";
  const urlQuery = searchParams.get("q") || "";
  const [sellers, setSellers] = useState<SellerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState(urlQuery);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [showAiMatcher, setShowAiMatcher] = useState(false);
  const [compareSupplierIds, setCompareSupplierIds] = useState<string[]>([]);

  function toggleCompareSupplier(id: string) {
    setCompareSupplierIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 4 ? [...prev, id] : prev
    );
  }
  const comparedSuppliers = useMemo(
    () => sellers.filter((s) => compareSupplierIds.includes(s.id)),
    [sellers, compareSupplierIds]
  );

  useSeo({
    title: city ? `Verified Manufacturers & Suppliers in ${city} — BharathMart` : "Verified Indian Manufacturers & Wholesale Suppliers — BharathMart",
    description: "Connect directly with verified B2B manufacturers, OEM machinery suppliers, and wholesale exporters across India.",
  });

  useEffect(() => {
    setSearchText(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    setLoading(true);
    api
      .get("/sellers", { params: city ? { city } : undefined })
      .then((res) => setSellers(Array.isArray(res.data) ? res.data : []))
      .catch(() => setSellers([]))
      .finally(() => setLoading(false));
  }, [city]);

  const filteredSellers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return sellers.filter((s) => {
      if (verifiedOnly && s.verificationStatus !== "VERIFIED") return false;
      if (q) {
        const hay = `${s.companyName} ${s.city || ""} ${s.state || ""} ${s.accountType || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sellers, searchText, verifiedOnly]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <PageHeader
        eyebrow="B2B Verified Supplier Directory"
        title={city ? `Manufacturers & Suppliers in ${city}` : "Find Verified Suppliers"}
        subtitle={
          loading
            ? "Loading verified supplier profiles…"
            : `${filteredSellers.length} verified manufacturer & wholesale supplier${filteredSellers.length === 1 ? "" : "s"}`
        }
        breadcrumbs={[{ label: "Home", to: "/" }, { label: "Suppliers" }]}
        actions={
          <>
            <button
              type="button"
              onClick={() => setShowAiMatcher((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 transition"
            >
              <Sparkles size={14} className="text-brand-blue" />
              {showAiMatcher ? "Hide AI Matcher" : "AI Supplier Matcher"}
            </button>
            <Link
              to="/post-requirement"
              className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold shadow-sm transition"
            >
              Post B2B RFQ
            </Link>
          </>
        }
      />

      {showAiMatcher && (
        <div className="mb-6">
          <AIRequirementBuilder />
        </div>
      )}

      <SurfaceCard className="p-4 mb-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search supplier by name, city, or capability..."
              className="input-glass w-full !pl-9 text-xs sm:text-sm"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(e) => setVerifiedOnly(e.target.checked)}
              className="rounded border-slate-300 text-brand-blue"
            />
            Verified GSTIN Suppliers Only
          </label>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className={!city ? "tab-glass-active !py-1.5 !px-3 text-xs" : "tab-glass !py-1.5 !px-3 text-xs"}
          >
            All Cities
          </button>
          {DEFAULT_TOP_CITIES.map((c) => (
            <button
              key={c.slug}
              type="button"
              onClick={() => setSearchParams({ city: c.name })}
              className={city === c.name ? "tab-glass-active !py-1.5 !px-3 text-xs" : "tab-glass !py-1.5 !px-3 text-xs"}
            >
              {c.name}
            </button>
          ))}
        </div>
      </SurfaceCard>

      {comparedSuppliers.length >= 2 && (
        <SurfaceCard className="p-4 mb-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <Scale size={15} className="text-brand-blue" /> Side-by-Side Supplier Comparison ({comparedSuppliers.length}/4)
            </h3>
            <button
              type="button"
              onClick={() => setCompareSupplierIds([])}
              className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
            >
              <X size={13} /> Clear Compare
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                  <th className="py-2 pr-3">Attribute</th>
                  {comparedSuppliers.map((sup) => (
                    <th key={sup.id} className="py-2 px-3 font-bold text-slate-900 dark:text-white">{sup.companyName}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                <tr>
                  <td className="py-2 pr-3 text-slate-500">Verification</td>
                  {comparedSuppliers.map((sup) => <td key={sup.id} className="py-2 px-3 font-semibold">{sup.verificationStatus}</td>)}
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-slate-500">Location</td>
                  {comparedSuppliers.map((sup) => <td key={sup.id} className="py-2 px-3">{[sup.city, sup.state].filter(Boolean).join(", ") || "India"}</td>)}
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-slate-500">Model / Segment</td>
                  {comparedSuppliers.map((sup) => <td key={sup.id} className="py-2 px-3">{sup.accountType}</td>)}
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-slate-500">Rating</td>
                  {comparedSuppliers.map((sup) => <td key={sup.id} className="py-2 px-3">{sup.rating > 0 ? `${sup.rating.toFixed(1)} ★` : "New"}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      )}

      {loading ? (
        <CardGridSkeleton count={6} colsClass="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" />
      ) : filteredSellers.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredSellers.map((s) => (
            <div key={s.id} className="space-y-1.5">
              <SupplierCard
                id={s.id}
                companyName={s.companyName}
                city={s.city}
                state={s.state}
                verified={s.verificationStatus === "VERIFIED"}
                rating={s.rating > 0 ? s.rating : undefined}
                categoryLabel={`${s.accountType || "B2B Wholesale"} Storefront`}
              />
              <button
                type="button"
                onClick={() => toggleCompareSupplier(s.id)}
                className={`w-full py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                  compareSupplierIds.includes(s.id)
                    ? "bg-brand-blue/10 border-brand-blue text-brand-blue"
                    : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-brand-blue"
                }`}
              >
                {compareSupplierIds.includes(s.id) ? "✓ Selected for Compare" : "+ Compare Supplier"}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Building2 size={22} />}
          title={city ? `No suppliers listed in ${city} yet` : "No suppliers match your search"}
          description="Try selecting All Cities or post a structured B2B RFQ so verified Pan-India suppliers can bid on your order."
          action={
            <>
              {city && (
                <button
                  type="button"
                  onClick={() => setSearchParams({})}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Show All Cities
                </button>
              )}
              <Link to="/post-requirement" className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold">
                Post B2B RFQ
              </Link>
            </>
          }
        />
      )}
    </div>
  );
}
