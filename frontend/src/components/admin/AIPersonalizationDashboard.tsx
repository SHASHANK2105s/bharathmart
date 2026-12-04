import { useState, useMemo } from "react";
import {
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  TrendingUp,
  Award,
  Zap,
  CheckCircle2,
  RefreshCw,
  ShoppingBag,
  Gift,
  ArrowUpRight,
  Layers,
  Eye,
  SlidersHorizontal
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell
} from "recharts";

// Retail (B2C) and Industrial (B2B) mock recommendation data
const RETAIL_RECOMMENDATIONS = [
  {
    id: "rec-1",
    name: "Premium Wireless Headphones",
    category: "Audio & Acoustics",
    context: "based on browsing history",
    price: "$249",
    confidence: "94%",
    badge: "Recommended for You",
    badgeType: "blue",
    image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=500&q=80",
    reason: "High affinity match with customer's 4 recent visits to Noise-Cancelling Audio category."
  },
  {
    id: "rec-2",
    name: "Smart Fitness Tracker",
    category: "Wearables & Health",
    context: "based on browsing history",
    price: "$249",
    confidence: "94%",
    badge: "Loyalty Discount: 15% Off",
    badgeType: "green",
    image: "https://images.unsplash.com/photo-1575311373937-040b8e1fd5b6?auto=format&fit=crop&w=500&q=80",
    reason: "Frequently bought together with Wireless Headphones in Platinum member segment."
  },
  {
    id: "rec-3",
    name: "Ultra-Slim Smartwatch Pro",
    category: "Wearables & Health",
    context: "based on cart history",
    price: "$329",
    confidence: "91%",
    badge: "Special Platinum Offer",
    badgeType: "purple",
    image: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=500&q=80",
    reason: "Complementary accessory for current device ecosystem."
  },
  {
    id: "rec-4",
    name: "Acoustic Noise-Cancelling Earbuds",
    category: "Audio & Acoustics",
    context: "based on search history",
    price: "$179",
    confidence: "89%",
    badge: "Top Rated Upsell",
    badgeType: "blue",
    image: "https://images.unsplash.com/photo-1590658268037-6bf12165a8df?auto=format&fit=crop&w=500&q=80",
    reason: "Customer searched for 'compact wireless travel audio' 2 days ago."
  }
];

const INDUSTRIAL_RECOMMENDATIONS = [
  {
    id: "ind-1",
    name: "VFFS Automated Pouch Packing System",
    category: "Packing Machines",
    context: "based on line inquiries",
    price: "₹4,80,000",
    confidence: "96%",
    badge: "Recommended for You",
    badgeType: "blue",
    image: "https://images.unsplash.com/photo-1586864387634-30a9da146ddb?auto=format&fit=crop&w=500&q=80",
    reason: "Matches RFQ parameters for 60 packs/min granule pouch packaging."
  },
  {
    id: "ind-2",
    name: "10-Head Rotary Multihead Weigher",
    category: "Filling Machines",
    context: "based on plant capacity",
    price: "₹6,20,000",
    confidence: "94%",
    badge: "Loyalty Discount: 10% Off",
    badgeType: "green",
    image: "https://images.unsplash.com/photo-1581094794329-c8112a89af12?auto=format&fit=crop&w=500&q=80",
    reason: "Pairs with existing VFFS line for ±0.2g high-speed portion control."
  },
  {
    id: "ind-3",
    name: "Industrial Double Helical Ribbon Blender",
    category: "Processing Machines",
    context: "based on powder batch history",
    price: "₹5,80,000",
    confidence: "92%",
    badge: "High-Throughput Match",
    badgeType: "purple",
    image: "https://images.unsplash.com/photo-1581092918056-0c4c3acd3789?auto=format&fit=crop&w=500&q=80",
    reason: "Customer viewed Spice Powder Turnkey Line specifications."
  },
  {
    id: "ind-4",
    name: "Automatic Shrink Tunnel with Web Sealer",
    category: "Secondary Packaging",
    context: "based on secondary pack inquiry",
    price: "₹3,40,000",
    confidence: "90%",
    badge: "End-of-Line Integration",
    badgeType: "blue",
    image: "https://images.unsplash.com/photo-1587293852726-70cdb56c2866?auto=format&fit=crop&w=500&q=80",
    reason: "Recommended end-of-line secondary packaging unit for palletizing."
  }
];

// Dual-color Donut Chart data matching screenshot (Gold 40%, Vibrant Blue 60%)
const DONUT_DATA = [
  { name: "Tier Progress", value: 1380, color: "#EAB308" }, // Gold
  { name: "Points Balance", value: 2070, color: "#0EA5E9" } // Vibrant Sky/Cyan Blue
];

// Stacked bar chart data matching the screenshot intervals
const TREND_DATA = [
  { period: "30 Day", purchaseFrequency: 180, upsellSuccess: 120 },
  { period: "60 Day", purchaseFrequency: 240, upsellSuccess: 160 },
  { period: "90 Day", purchaseFrequency: 290, upsellSuccess: 190 },
  { period: "120 Day", purchaseFrequency: 330, upsellSuccess: 220 },
  { period: "150 Day", purchaseFrequency: 370, upsellSuccess: 250 },
  { period: "180 Day", purchaseFrequency: 440, upsellSuccess: 290 },
  { period: "210 Day", purchaseFrequency: 390, upsellSuccess: 260 },
  { period: "240 Day", purchaseFrequency: 470, upsellSuccess: 310 },
  { period: "270 Day", purchaseFrequency: 460, upsellSuccess: 330 },
  { period: "300 Day", purchaseFrequency: 510, upsellSuccess: 360 }
];

interface AIPersonalizationDashboardProps {
  className?: string;
  initialMode?: "retail" | "industrial";
}

export default function AIPersonalizationDashboard({
  className = "",
  initialMode = "retail"
}: AIPersonalizationDashboardProps) {
  const [catalogMode, setCatalogMode] = useState<"retail" | "industrial">(initialMode);
  const [recIndex, setRecIndex] = useState(0);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState("Sarah Jenkins (Platinum VIP)");

  const recommendations = catalogMode === "retail" ? RETAIL_RECOMMENDATIONS : INDUSTRIAL_RECOMMENDATIONS;

  function nextRec() {
    setRecIndex((prev) => (prev + 1) % recommendations.length);
  }

  function prevRec() {
    setRecIndex((prev) => (prev - 1 + recommendations.length) % recommendations.length);
  }

  // Display 2 items side-by-side in the card
  const visibleRecs = [
    recommendations[recIndex],
    recommendations[(recIndex + 1) % recommendations.length]
  ];

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Top Main Dashboard Header matching the screenshot */}
      <div className="bg-white dark:bg-dark-surface rounded-3xl p-6 sm:p-8 border border-gray-200 dark:border-dark-border shadow-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="text-center md:text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-900/30 text-brand-blue dark:text-blue-400 text-xs font-semibold mb-2 border border-blue-200 dark:border-blue-800">
              <Sparkles size={14} className="text-yellow-500" />
              <span>Real-Time Predictive Intelligence Engine</span>
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl lg:text-4xl text-[#0B1528] dark:text-white tracking-tight">
              AI-Powered Retail Personalization Dashboard
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 dark:text-dark-textMuted mt-1">
              Real-Time Product Recommendations & Loyalty Insights
            </p>
          </div>

          {/* Mode & Customer Switcher */}
          <div className="flex flex-wrap items-center justify-center md:justify-end gap-2.5">
            <div className="inline-flex rounded-xl bg-gray-100 dark:bg-dark-surface2 p-1 border border-gray-200 dark:border-dark-border">
              <button
                onClick={() => {
                  setCatalogMode("retail");
                  setRecIndex(0);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  catalogMode === "retail"
                    ? "bg-white dark:bg-dark-surface text-brand-blue shadow-xs"
                    : "text-gray-500 hover:text-gray-900 dark:text-dark-textMuted"
                }`}
              >
                Retail (B2C)
              </button>
              <button
                onClick={() => {
                  setCatalogMode("industrial");
                  setRecIndex(0);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  catalogMode === "industrial"
                    ? "bg-white dark:bg-dark-surface text-brand-blue shadow-xs"
                    : "text-gray-500 hover:text-gray-900 dark:text-dark-textMuted"
                }`}
              >
                Industrial (B2B)
              </button>
            </div>

            <select
              value={selectedCustomer}
              onChange={(e) => setSelectedCustomer(e.target.value)}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-gray-50 dark:bg-dark-surface2 border border-gray-200 dark:border-dark-border text-gray-700 dark:text-gray-300 outline-none"
            >
              <option value="Sarah Jenkins (Platinum VIP)">👤 Sarah Jenkins (Platinum VIP)</option>
              <option value="Apex Agro Foods Ltd. (Industrial Tier 1)">🏭 Apex Agro Foods Ltd. (Tier 1)</option>
              <option value="Vikram Malhotra (Gold Member)">👤 Vikram Malhotra (Gold Member)</option>
            </select>
          </div>
        </div>
      </div>

      {/* 3-Card Panoramic Grid matching screenshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        
        {/* =================================================================== */}
        {/* CARD 1 (Left): Product Recommendations                              */}
        {/* =================================================================== */}
        <div className="lg:col-span-5 bg-white dark:bg-dark-surface rounded-3xl p-6 border border-gray-200 dark:border-dark-border shadow-md flex flex-col justify-between relative">
          <div>
            {/* Card Header */}
            <div className="flex items-start justify-between mb-4">
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-gray-900 dark:text-white">
                  Product Recommendations
                </h3>
                <p className="text-xs text-gray-400 dark:text-dark-textMuted">
                  Real-time AI behavioral affinity matching
                </p>
              </div>
              <div className="relative">
                <button
                  onClick={() => setActiveMenu(activeMenu === "rec" ? null : "rec")}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-dark-surface2"
                >
                  <MoreVertical size={16} />
                </button>
                {activeMenu === "rec" && (
                  <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-dark-surface2 border border-gray-200 dark:border-dark-border rounded-xl shadow-xl py-1.5 z-30 text-xs">
                    <button
                      onClick={() => setActiveMenu(null)}
                      className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-dark-surface"
                    >
                      Refresh Recommendations
                    </button>
                    <button
                      onClick={() => setActiveMenu(null)}
                      className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-dark-surface"
                    >
                      Adjust AI Weights
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Product Recommendations Horizontal Pair Carousel */}
            <div className="relative mt-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {visibleRecs.map((item, idx) => (
                  <div
                    key={`${item.id}-${idx}`}
                    className="bg-gray-50 dark:bg-dark-surface2 rounded-2xl p-4 border border-gray-100 dark:border-dark-border flex flex-col justify-between group hover:shadow-md transition-all"
                  >
                    <div>
                      {/* Top AI Confidence Badge */}
                      <div className="flex items-center justify-between mb-3">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-pulse" />
                          <span>AI Confidence Score: {item.confidence}</span>
                        </span>
                      </div>

                      {/* Product Image Container */}
                      <div className="relative aspect-square rounded-xl overflow-hidden bg-white dark:bg-dark-surface mb-3 p-3 flex items-center justify-center border border-gray-100 dark:border-dark-border">
                        <img
                          src={item.image}
                          alt={item.name}
                          className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>

                      {/* Product Details */}
                      <h4 className="font-display font-bold text-xs sm:text-sm text-gray-900 dark:text-white line-clamp-1 mb-0.5">
                        {item.name}
                      </h4>
                      <p className="text-[11px] text-gray-400 dark:text-dark-textMuted mb-2">
                        {item.context}
                      </p>
                      <div className="font-display font-black text-base text-gray-900 dark:text-white mb-3">
                        {item.price}
                      </div>
                    </div>

                    {/* Bottom Action Pill Badge matching screenshot */}
                    <div>
                      {item.badgeType === "green" ? (
                        <span className="w-full inline-block text-center py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          {item.badge}
                        </span>
                      ) : (
                        <span className="w-full inline-block text-center py-1.5 px-2.5 rounded-lg text-[11px] font-bold bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                          {item.badge}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Circular Navigation Buttons between cards */}
              <div className="absolute -left-3 top-1/2 -translate-y-1/2">
                <button
                  onClick={prevRec}
                  className="w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-500 text-white shadow-lg flex items-center justify-center transition-all scale-90 hover:scale-100"
                  title="Previous Recommendation"
                >
                  <ChevronLeft size={16} />
                </button>
              </div>
              <div className="absolute -right-3 top-1/2 -translate-y-1/2">
                <button
                  onClick={nextRec}
                  className="w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-500 text-white shadow-lg flex items-center justify-center transition-all scale-90 hover:scale-100"
                  title="Next Recommendation"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-gray-100 dark:border-dark-border flex items-center justify-between text-[11px] text-gray-400">
            <span>Showing {recIndex + 1} & {(recIndex + 1) % recommendations.length + 1} of {recommendations.length}</span>
            <span className="text-brand-blue font-semibold cursor-pointer hover:underline">
              Model: Multi-Armed Bandit v4.2
            </span>
          </div>
        </div>

        {/* =================================================================== */}
        {/* CARD 2 (Center): Customer Loyalty Overview                          */}
        {/* =================================================================== */}
        <div className="lg:col-span-3 bg-white dark:bg-dark-surface rounded-3xl p-6 border border-gray-200 dark:border-dark-border shadow-md flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-start justify-between mb-2">
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-gray-900 dark:text-white">
                  Customer Loyalty Overview
                </h3>
                <p className="text-xs text-gray-400 dark:text-dark-textMuted">
                  Loyalty Tier: Platinum (92% Retention)
                </p>
              </div>
              <button
                onClick={() => setActiveMenu(activeMenu === "loyalty" ? null : "loyalty")}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                <MoreVertical size={16} />
              </button>
            </div>

            {/* Circular Donut Gauge with Center Label */}
            <div className="relative flex flex-col items-center justify-center my-4">
              <div className="w-48 h-48 relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={DONUT_DATA}
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={78}
                      startAngle={90}
                      endAngle={-270}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {DONUT_DATA.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>

                {/* Donut Center Display */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[11px] font-semibold text-gray-500 dark:text-dark-textMuted">
                    Points Balance
                  </span>
                  <span className="font-display font-black text-2xl sm:text-3xl text-gray-900 dark:text-white">
                    3,450
                  </span>
                </div>
              </div>
            </div>

            {/* Right / Breakdown Stats */}
            <div className="space-y-3 pt-2">
              <div className="flex justify-end">
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  +50 Points Earned Today
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-yellow-500" />
                    <span className="text-gray-600 dark:text-dark-textMuted">Tier Qualification:</span>
                  </div>
                  <span className="font-bold text-gray-900 dark:text-white">3,450 pts</span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                    <span className="text-gray-600 dark:text-dark-textMuted">Active Redeemable:</span>
                  </div>
                  <span className="font-bold text-gray-900 dark:text-white">3,450 pts</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Card Footer */}
          <div className="pt-4 mt-4 border-t border-gray-100 dark:border-dark-border flex items-center justify-between text-xs">
            <div>
              <span className="text-gray-400 block text-[10px]">Current Tier</span>
              <span className="font-bold text-brand-blue">Platinum (92% Ret.)</span>
            </div>
            <div className="text-right">
              <span className="text-gray-400 block text-[10px]">Net Value</span>
              <span className="font-bold text-gray-900 dark:text-white">₹3,450 INR</span>
            </div>
          </div>
        </div>

        {/* =================================================================== */}
        {/* CARD 3 (Right): Behavioral Insights & Trends                        */}
        {/* =================================================================== */}
        <div className="lg:col-span-4 bg-white dark:bg-dark-surface rounded-3xl p-6 border border-gray-200 dark:border-dark-border shadow-md flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-start justify-between mb-2">
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-gray-900 dark:text-white">
                  Behavioral Insights & Trends
                </h3>
                <p className="text-xs text-gray-400 dark:text-dark-textMuted">
                  Real time by Active Regions of Purchase: 30 Days
                </p>
              </div>
              <button
                onClick={() => setActiveMenu(activeMenu === "trends" ? null : "trends")}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                <MoreVertical size={16} />
              </button>
            </div>

            {/* Custom Legend matching screenshot */}
            <div className="flex items-center gap-4 my-3 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1A3FA0]" />
                <span className="text-gray-700 dark:text-gray-300 font-medium">Purchase Frequency</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#06B6D4]" />
                <span className="text-gray-700 dark:text-gray-300 font-medium">AI Upsell Success</span>
              </div>
            </div>

            {/* Stacked Bar Chart */}
            <div className="h-56 w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={TREND_DATA}
                  margin={{ top: 10, right: 0, left: -25, bottom: 0 }}
                  barSize={14}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="period"
                    tick={{ fontSize: 9, fill: "#94A3B8" }}
                    axisLine={{ stroke: "#CBD5E1" }}
                    tickLine={false}
                  />
                  <YAxis
                    ticks={[0, 100, 150, 300, 500]}
                    tick={{ fontSize: 9, fill: "#94A3B8" }}
                    axisLine={{ stroke: "#CBD5E1" }}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0F172A",
                      borderColor: "#334155",
                      borderRadius: "0.75rem",
                      color: "#fff",
                      fontSize: "11px"
                    }}
                  />
                  <Bar
                    dataKey="purchaseFrequency"
                    stackId="a"
                    fill="#1A3FA0"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="upsellSuccess"
                    stackId="a"
                    fill="#06B6D4"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Bottom AI Prediction Banner matching screenshot */}
          <div className="mt-4 p-3.5 rounded-2xl bg-gradient-to-r from-blue-50 to-cyan-50 dark:from-blue-950/40 dark:to-cyan-950/40 border border-blue-200 dark:border-blue-900/60 flex items-center gap-2.5">
            <Sparkles size={18} className="text-blue-600 dark:text-cyan-400 shrink-0" />
            <p className="text-xs font-bold text-blue-950 dark:text-blue-200 leading-tight">
              AI Prediction: 78% Likelihood of Next Purchase Within 7 Days
            </p>
          </div>
        </div>

      </div>
    </div>
  );
}
