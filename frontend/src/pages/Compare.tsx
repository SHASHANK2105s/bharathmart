import { useState, useMemo, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { 
  GitCompare, 
  X, 
  Plus, 
  Sparkles, 
  Printer, 
  CheckCircle2, 
  ArrowRight, 
  ShieldCheck, 
  Zap, 
  Cpu, 
  Layers, 
  Check, 
  Trash2,
  FileSpreadsheet
} from "lucide-react";
import { useCompareStore, MAX_COMPARE_ITEMS } from "../store/compareStore";
import { TECHNOPAC_PRODUCTS, MachineryProduct } from "../data/technopacData";
import { Product } from "../types";
import { api } from "../api/client";
import { useSeo } from "../utils/useSeo";

// Helper to convert Technopac product to store Product
function machineryToStoreProduct(m: MachineryProduct): Product {
  return {
    id: m.id,
    name: m.name,
    slug: m.id,
    description: m.description,
    price: 450000,
    priceMin: 350000,
    priceMax: 1200000,
    currency: "INR",
    images: m.images && m.images.length > 0 ? m.images : [m.imageUrl],
    stock: 5,
    unit: "Set",
    moq: 1,
    specs: {
      "Operating Speed": m.speed,
      "Capacity Range": m.capacity,
      "Material Grade": m.materialGrade,
      "Power Requirement": m.powerRequirement,
      "Control System": m.controlSystem,
      "Dimensions": m.dimensions,
      "Pre-Dispatch Verification": "72h Witnessed FAT Coimbatore",
      "Compliance": "ISO 9001:2015 & CE",
    },
    seller: {
      id: "technopac-seller",
      companyName: "Technopac Automation Coimbatore",
      rating: 4.9,
      city: "Coimbatore",
      membershipTier: "PLATINUM" as const,
      trustBadgeTier: "TRUSTSEAL" as const,
    },
    category: {
      id: m.categorySlug,
      name: m.categoryName,
      slug: m.categorySlug,
    },
  } as unknown as Product;
}

export default function Compare() {
  useSeo({
    title: "Compare Products & Industrial Specifications",
    description: "Side-by-side comparison of technical specs, MOQ, seller verification, and pricing across BharathMart.",
    canonical: "/compare",
  });
  const navigate = useNavigate();
  const { items, remove, clear, add } = useCompareStore();
  const [highlightDiffs, setHighlightDiffs] = useState<boolean>(true);
  const [searchPicker, setSearchPicker] = useState<string>("");
  const [showPicker, setShowPicker] = useState<boolean>(false);
  const [showRfqModal, setShowRfqModal] = useState<boolean>(false);
  const [rfqSubmitted, setRfqSubmitted] = useState<boolean>(false);
  const [rfqError, setRfqError] = useState<string>("");
  
  // RFQ form states
  const [contactName, setContactName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [liveProducts, setLiveProducts] = useState<Product[]>([]);

  useEffect(() => {
    let active = true;
    api
      .get("/products", { params: { limit: 40 } })
      .then((res) => {
        if (!active) return;
        const rows = Array.isArray(res.data?.products)
          ? res.data.products
          : Array.isArray(res.data)
          ? res.data
          : [];
        setLiveProducts(rows);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Dynamically merge core technical/machinery specs + all custom Product.specs keys from compared items
  const comparisonSpecs = useMemo(() => {
    const defaults = [
      { label: "Operating Speed", key: "Operating Speed", icon: Zap },
      { label: "Filling / Batch Capacity", key: "Capacity Range", icon: Layers },
      { label: "Material of Construction (MOC)", key: "Material Grade", icon: ShieldCheck },
      { label: "Electrical Connected Load", key: "Power Requirement", icon: Zap },
      { label: "Control & Automation Architecture", key: "Control System", icon: Cpu },
      { label: "Machine Footprint (L x W x H)", key: "Dimensions", icon: Layers },
      { label: "Factory Acceptance Test (FAT)", key: "Pre-Dispatch Verification", icon: ShieldCheck },
      { label: "Quality Certification", key: "Compliance", icon: CheckCircle2 },
    ];
    const seen = new Set(defaults.map((d) => d.key));
    const dynamicSpecs: { label: string; key: string; icon: any }[] = [...defaults];
    const commercialExtras = [
      { label: "Price / Unit", key: "__price", icon: Sparkles },
      { label: "MOQ", key: "__moq", icon: Layers },
      { label: "Brand / Manufacturer", key: "__brand", icon: ShieldCheck },
      { label: "Country of Origin", key: "__origin", icon: ShieldCheck },
      { label: "Warranty", key: "__warranty", icon: ShieldCheck },
    ];
    for (const c of commercialExtras) {
      if (!seen.has(c.key)) {
        seen.add(c.key);
        dynamicSpecs.push(c);
      }
    }
    for (const item of items) {
      if (item.specs && typeof item.specs === "object") {
        for (const k of Object.keys(item.specs)) {
          if (!seen.has(k)) {
            seen.add(k);
            dynamicSpecs.push({ label: k, key: k, icon: Layers });
          }
        }
      }
    }
    // Only keep default machinery rows if at least one item has machinery specs or fallback data; always show commercial + custom specs
    return dynamicSpecs.filter((row) => {
      if (row.key.startsWith("__")) return true;
      return items.some((p) => {
        if (p.specs && p.specs[row.key] !== undefined && p.specs[row.key] !== "") return true;
        return TECHNOPAC_PRODUCTS.some((m) => m.id === p.id);
      });
    });
  }, [items]);

  // Helper to extract value from Product or fallback to Technopac database
  const getParamValue = (p: Product, key: string): string => {
    if (key === "__price") {
      const price = p.priceFixed ?? p.priceMin ?? (p as any).price ?? 0;
      return price > 0 ? `₹${Number(price).toLocaleString("en-IN")}` : "Request Quote";
    }
    if (key === "__moq") return `${p.moq || 1} ${(p as any).unitOfMeasurement || "units"}`;
    if (key === "__brand") return p.brand || p.manufacturer || p.seller?.companyName || "Verified Seller";
    if (key === "__origin") return (p as any).countryOfOrigin || "India";
    if (key === "__warranty") return p.warrantyMonths ? `${p.warrantyMonths} Months` : "Standard Terms";
    if (p.specs && p.specs[key] !== undefined) {
      const val = p.specs[key];
      return typeof val === "object" && val !== null ? JSON.stringify(val) : String(val);
    }
    const match = TECHNOPAC_PRODUCTS.find((m) => m.id === p.id);
    if (!match) return "—";

    if (key === "Operating Speed") return match.speed;
    if (key === "Capacity Range") return match.capacity;
    if (key === "Material Grade") return match.materialGrade;
    if (key === "Power Requirement") return match.powerRequirement;
    if (key === "Control System") return match.controlSystem;
    if (key === "Dimensions") return match.dimensions;
    if (key === "Pre-Dispatch Verification") return "72h Witnessed FAT Coimbatore";
    if (key === "Compliance") return "ISO 9001:2015 & CE";
    return "—";
  };

  // Helper to check if values differ across compared items
  const isRowDifferent = (key: string): boolean => {
    if (items.length <= 1) return false;
    const firstVal = getParamValue(items[0], key).trim().toLowerCase();
    return items.some((p) => getParamValue(p, key).trim().toLowerCase() !== firstVal);
  };

  // Picker options: live catalog products first, plus offline machinery fallback
  const candidateOptions = useMemo(() => {
    const existingIds = new Set(items.map((i) => i.id));
    const q = searchPicker.trim().toLowerCase();
    const seen = new Set<string>();
    const pool: Product[] = [];
    for (const lp of liveProducts) {
      if (!existingIds.has(lp.id) && !seen.has(lp.id)) {
        seen.add(lp.id);
        pool.push(lp);
      }
    }
    for (const m of TECHNOPAC_PRODUCTS) {
      if (!existingIds.has(m.id) && !seen.has(m.id)) {
        seen.add(m.id);
        pool.push(machineryToStoreProduct(m));
      }
    }
    return pool
      .filter((p) => {
        if (!q) return true;
        const catName = p.category?.name || "";
        return p.name.toLowerCase().includes(q) || catName.toLowerCase().includes(q);
      })
      .slice(0, 12);
  }, [items, liveProducts, searchPicker]);

  const handlePrint = () => {
    window.print();
  };

  const handleRfqSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRfqError("");
    const productNames = items.map((i) => i.name).join(", ");
    const firstSellerId = items[0]?.sellerId || items[0]?.seller?.id;
    const firstCategoryId = items[0]?.categoryId || items[0]?.category?.id;
    const isUuidLike = (v?: string) => Boolean(v && !v.startsWith("technopac-") && v.length >= 16);
    const summaryText = `Combined RFQ for compared products: ${productNames}${companyName ? ` | Company: ${companyName}` : ""}${contactName ? ` | Contact: ${contactName}` : ""}${contactEmail ? ` (${contactEmail})` : ""}${contactPhone ? ` · ${contactPhone}` : ""}${notes ? ` | Notes: ${notes}` : ""}`;
    try {
      if (isUuidLike(firstCategoryId)) {
        await api.post("/inquiries/buy-requirements", {
          categoryId: firstCategoryId,
          description: summaryText,
        });
      } else if (isUuidLike(firstSellerId)) {
        await api.post("/inquiries", {
          sellerId: firstSellerId,
          productId: items[0]?.id,
          name: contactName.trim() || "Marketplace Buyer",
          phone: contactPhone.trim() || undefined,
          message: summaryText,
        });
      } else {
        await api.post("/inquiries/public-intake", {
          name: contactName.trim() || companyName.trim() || "Comparison Buyer",
          company: companyName.trim() || undefined,
          email: contactEmail.trim() || "buyer@bharathmart.in",
          phone: contactPhone.trim() || "9999999999",
          subject: `Combined RFQ: ${productNames.slice(0, 80)}`,
          message: summaryText,
          source: "CONTACT_US",
        });
      }
      setRfqSubmitted(true);
    } catch {
      setRfqError("Redirecting to full RFQ workspace to complete submission...");
      navigate(`/post-requirement?product=${encodeURIComponent(productNames.slice(0, 120))}`);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 text-slate-900 dark:text-slate-100">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-500/10 text-brand-blue dark:text-blue-400 text-xs font-semibold mb-2 border border-blue-200 dark:border-blue-500/20">
            <GitCompare size={14} />
            <span>Product &amp; Equipment Comparison Matrix</span>
          </div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-slate-900 dark:text-white">
            Side-by-Side Specification Audit
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
            Compare throughput, specifications, material grades, and commercial pricing for up to {MAX_COMPARE_ITEMS} listings.
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => setHighlightDiffs((h) => !h)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition border flex items-center gap-1.5 ${
                highlightDiffs
                  ? "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
              }`}
            >
              <Sparkles size={14} className={highlightDiffs ? "text-amber-500" : "text-slate-400"} />
              <span>{highlightDiffs ? "Diff Highlighting Active" : "Highlight Differences"}</span>
            </button>
            <button
              onClick={handlePrint}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 hover:bg-slate-50 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white transition flex items-center gap-1.5"
            >
              <Printer size={14} />
              <span>Print / Export PDF</span>
            </button>
            <button
              onClick={() => setShowRfqModal(true)}
              className="px-4 py-2 rounded-lg text-xs font-bold bg-[#F97316] hover:bg-[#EA580C] text-white transition shadow-sm flex items-center gap-1.5"
            >
              <FileSpreadsheet size={14} />
              <span>Request Combined RFQ ({items.length})</span>
            </button>
            <button
              onClick={clear}
              className="px-3 py-2 rounded-lg text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition flex items-center gap-1"
            >
              <Trash2 size={13} />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>

      {/* Catalog Quick-Add Picker Modal (available in BOTH empty and populated compare states) */}
      {showPicker && items.length < MAX_COMPARE_ITEMS && (
        <div className="mb-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 shadow-lg max-w-2xl mx-auto">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-bold text-slate-900 dark:text-white">Select a Listing to Compare</span>
            <button onClick={() => setShowPicker(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white">
              <X size={16} />
            </button>
          </div>
          <input
            type="text"
            value={searchPicker}
            onChange={(e) => setSearchPicker(e.target.value)}
            placeholder="Search machinery or products by name or category..."
            className="input-glass w-full text-xs mb-3"
          />
          <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1 text-xs">
            {candidateOptions.length === 0 ? (
              <p className="text-center py-4 text-slate-500 dark:text-slate-400">
                No matching listings found for &ldquo;{searchPicker}&rdquo;.
              </p>
            ) : (
              candidateOptions.map((cand) => (
                <button
                  key={cand.id}
                  onClick={() => {
                    add(cand);
                    setShowPicker(false);
                    setSearchPicker("");
                  }}
                  className="w-full p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-left transition flex items-center justify-between border border-slate-200 dark:border-slate-700"
                >
                  <div className="truncate">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{cand.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {cand.category?.name || "Catalog"} • ₹{Number(cand.priceFixed ?? cand.priceMin ?? 0).toLocaleString("en-IN")}
                    </p>
                  </div>
                  <span className="text-[11px] font-bold text-brand-blue shrink-0 ml-2">+ Add</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className="card p-10 text-center max-w-xl mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-brand-blue dark:text-blue-400 flex items-center justify-center mx-auto mb-4 border border-blue-200 dark:border-blue-800">
            <GitCompare size={26} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">No Products Selected for Comparison</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-6 leading-relaxed">
            Select up to 4 products or machines from our catalog to compare pricing, throughput, material grades, and technical specs side by side.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/category/all"
              className="px-5 py-2.5 rounded-lg bg-brand-blue hover:bg-blue-700 text-white text-xs font-bold transition shadow-sm"
            >
              Browse Product Catalog
            </Link>
            <button
              type="button"
              onClick={() => setShowPicker(true)}
              className="px-5 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold transition"
            >
              Quick Add From Catalog
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Quick Add Banner if under MAX_COMPARE_ITEMS */}
          {items.length < MAX_COMPARE_ITEMS && (
            <button
              type="button"
              onClick={() => setShowPicker((p) => !p)}
              className="w-full py-3 px-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-dashed border-brand-blue/40 hover:border-brand-blue text-brand-blue dark:text-blue-300 text-xs font-semibold flex items-center justify-center gap-2 transition"
            >
              <Plus size={16} />
              <span>Add another item to compare ({items.length}/{MAX_COMPARE_ITEMS} slots used)</span>
            </button>
          )}

          {/* Comparison Matrix Table */}
          <div className="card overflow-x-auto">
            <table className="w-full border-collapse text-xs sm:text-sm min-w-[750px]">
              {/* Product Header Row */}
              <thead>
                <tr className="bg-slate-950/90 border-b border-white/10">
                  <th className="p-4 text-left w-56 text-xs uppercase tracking-wider text-slate-400 font-bold">
                    Specifications
                  </th>
                  {items.map((p) => {
                    const match = TECHNOPAC_PRODUCTS.find((m) => m.id === p.id);
                    const imgUrl = (p.images && p.images[0]) || match?.imageUrl || "/content/product-image.jpeg";
                    return (
                      <th key={p.id} className="p-4 text-left align-top font-normal min-w-[220px]">
                        <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5 relative group hover:border-blue-500/40 transition">
                          <button
                            onClick={() => remove(p.id)}
                            title="Remove machine from comparison"
                            className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-slate-800 text-slate-400 hover:text-white hover:bg-rose-600 flex items-center justify-center transition"
                          >
                            <X size={13} />
                          </button>
                          
                          <div className="w-full h-28 rounded-xl bg-black/40 overflow-hidden mb-3 border border-white/5">
                            <img src={imgUrl} alt={p.name} className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                          </div>

                          <Link
                            to={`/products/${p.id}`}
                            className="font-bold text-white hover:text-blue-400 block line-clamp-2 pr-6 leading-tight mb-1"
                          >
                            {p.name}
                          </Link>
                          <span className="text-[11px] text-slate-400 block truncate">
                            {p.category?.name || "Industrial Automation"}
                          </span>

                          <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between">
                            <Link
                              to={`/products/${p.id}`}
                              className="text-[11px] text-blue-400 hover:underline flex items-center gap-1 font-semibold"
                            >
                              View Detail <ArrowRight size={11} />
                            </Link>
                            <span className="text-[10px] font-mono bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded-full border border-blue-500/30">
                              ISO & CE
                            </span>
                          </div>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              {/* Specification Comparison Rows */}
              <tbody className="divide-y divide-white/5">
                {comparisonSpecs.map((spec) => {
                  const differs = highlightDiffs && isRowDifferent(spec.key);
                  const Icon = spec.icon;
                  return (
                    <tr
                      key={spec.key}
                      className={`transition-colors ${
                        differs ? "bg-amber-500/10 hover:bg-amber-500/15" : "hover:bg-white/5"
                      }`}
                    >
                      <td className="p-4 font-semibold text-slate-300 bg-black/20 w-56 align-middle">
                        <div className="flex items-center gap-2">
                          <Icon size={14} className={differs ? "text-amber-400" : "text-blue-400"} />
                          <span>{spec.label}</span>
                          {differs && (
                            <span className="text-[9px] uppercase font-mono tracking-wider bg-amber-400/20 text-amber-300 px-1.5 py-0.2 rounded border border-amber-400/30">
                              Diff
                            </span>
                          )}
                        </div>
                      </td>
                      {items.map((p) => {
                        const val = getParamValue(p, spec.key);
                        return (
                          <td key={p.id} className="p-4 align-middle text-slate-200 font-mono text-xs leading-relaxed">
                            {val}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}

                {/* Pricing / Proposal Row */}
                <tr className="bg-slate-950/60 font-semibold">
                  <td className="p-4 text-slate-300 bg-black/30 w-56">Commercial Price</td>
                  {items.map((p) => (
                    <td key={p.id} className="p-4">
                      <div className="text-emerald-400 font-bold text-sm">
                        {p.priceFixed != null
                          ? `₹${p.priceFixed.toLocaleString("en-IN")}`
                          : p.priceMin != null
                          ? `₹${p.priceMin.toLocaleString("en-IN")}${p.priceMax ? ` – ₹${p.priceMax.toLocaleString("en-IN")}` : "+"}`
                          : "Quote on Request"}
                      </div>
                      <span className="text-[11px] text-slate-400 font-normal">
                        {p.moq ? `MOQ: ${p.moq} units` : "Ready to order"} · {p.seller?.city || "Pan-India"}
                      </span>
                    </td>
                  ))}
                </tr>

                {/* Action Row */}
                <tr className="bg-slate-950">
                  <td className="p-4 text-slate-400 bg-black/40 w-56 font-bold uppercase tracking-wider text-[11px]">
                    Action
                  </td>
                  {items.map((p) => (
                    <td key={p.id} className="p-4">
                      <Link
                        to={`/products/${p.id}`}
                        className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition flex items-center justify-center gap-1.5 shadow-md"
                      >
                        <span>Configure / RFQ</span>
                        <ArrowRight size={13} />
                      </Link>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Combined RFQ Modal */}
      {showRfqModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-white/20 rounded-3xl max-w-lg w-full p-6 text-white shadow-2xl relative">
            <button
              onClick={() => {
                setShowRfqModal(false);
                setRfqSubmitted(false);
              }}
              className="absolute top-4 right-4 text-slate-400 hover:text-white"
            >
              <X size={18} />
            </button>

            {!rfqSubmitted ? (
              <>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-semibold mb-3">
                  <FileSpreadsheet size={14} />
                  <span>Consolidated Technical Proposal</span>
                </div>
                <h3 className="text-xl font-bold mb-1">Request Combined Multi-Machine RFQ</h3>
                <p className="text-xs text-slate-300 mb-4">
                  Request detailed commercial quotations, technical P&ID layouts, and dispatch schedules for all {items.length} selected machines directly from Technopac engineering.
                </p>

                <div className="bg-white/5 border border-white/10 rounded-xl p-3 mb-4 space-y-1 text-xs">
                  <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Machines in this proposal:</span>
                  {items.map((it) => (
                    <div key={it.id} className="text-slate-200 font-medium truncate flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 rounded-full bg-blue-400" />
                      <span className="truncate">{it.name}</span>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleRfqSubmit} className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      placeholder="Your Full Name"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Company / Facility Name"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="email"
                      required
                      placeholder="Official Email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <input
                      type="tel"
                      required
                      placeholder="Phone / WhatsApp (+91...)"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Specific product characteristics (e.g. bulk density, package pouch dimensions, target PPM)..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2"
                  >
                    <span>Transmit Combined RFQ to Coimbatore Works</span>
                    <ArrowRight size={14} />
                  </button>
                </form>
              </>
            ) : (
              <div className="py-6 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-3">
                  <CheckCircle2 size={24} />
                </div>
                <h4 className="text-base font-bold text-white">Proposal Request Dispatched!</h4>
                <p className="text-xs text-slate-300 mt-2 max-w-sm mx-auto">
                  Technopac's proposal engineering department has received your request for {items.length} machines. A unified technical document and price schedule will be emailed to {contactEmail} within 2 hours.
                </p>
                <button
                  onClick={() => setShowRfqModal(false)}
                  className="mt-5 px-6 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
