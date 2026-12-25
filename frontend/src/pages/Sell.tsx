import { Link } from "react-router-dom";
import { Check, ArrowRight, ShieldCheck, Crown, Factory, Wrench } from "lucide-react";
import StartSellingBanner from "../components/StartSellingBanner";
import { useAuthStore } from "../store/authStore";

import { useSeo } from "../utils/useSeo";

const SELLER_TIERS = [
  {
    name: "Free Starter",
    price: "₹0",
    period: "/year",
    badge: "Open Entry",
    summary: "Ideal for testing product demand and verifying your storefront.",
    featured: false,
    accent: "from-slate-400 to-slate-500",
    features: [
      "Up to 15 product & spare listings",
      "10 verified BuyLeads / month",
      "Direct B2C retail & UPI cart checkout",
      "GST invoice generation",
    ],
  },
  {
    name: "Silver Growth",
    price: "₹9,999",
    period: "/year",
    badge: "Regional Growth",
    summary: "Built for SME manufacturers & regional distributors expanding pan-India.",
    featured: false,
    accent: "from-blue-500 to-indigo-600",
    features: [
      "Up to 100 active SKUs & bulk slabs",
      "75 verified B2B BuyLeads / month",
      "Verified GST Badge on catalog & quotes",
      "Seller Coupon & Volume Discount Studio",
    ],
  },
  {
    name: "Gold TrustSeal",
    price: "₹24,999",
    period: "/year",
    badge: "Most Popular",
    summary: "Maximum visibility across Industrial Search, RFQs & Sponsored Service slots.",
    featured: true,
    accent: "from-[#FF9933] via-[#FFC93C] to-[#F97316]",
    features: [
      "Unlimited products, machinery & service plans",
      "300 verified BuyLeads / month + bonus credits",
      "Priority Search Boost & TrustSeal verification badge",
      "Dedicated Account Manager & CRM lead sync",
    ],
  },
  {
    name: "Platinum OEM",
    price: "₹59,999",
    period: "/year",
    badge: "Enterprise",
    summary: "For large industrial brands managing multi-plant teams, FAT & exports.",
    featured: false,
    accent: "from-emerald-500 to-brand-blue",
    features: [
      "Unlimited SKUs, variants, datasheets & BuyLeads",
      "Custom branded storefront & API key access",
      "NACH autopay & multi-user staff RBAC seats",
      "Priority Turnkey & Field Technician dispatching",
    ],
  },
];

export default function Sell() {
  useSeo({
    title: "Sell Products & Services on BharathMart",
    description: "Launch your GST-verified B2B wholesale, B2C retail, or technical service storefront on BharathMart.",
    canonical: "/sell",
  });
  const { user } = useAuthStore();
  const actionPath = user?.role === "SELLER" ? "/dashboard/seller?tab=subscription" : "/signup?role=SELLER";

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-12">
      {/* Header Pitch */}
      <div className="text-center max-w-3xl mx-auto space-y-3">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-brand-blue/10 text-brand-blue dark:text-blue-300">
          <Factory size={13} /> BharathMart Growth &amp; Membership Plans
        </span>
        <h1 className="font-display font-extrabold text-3xl sm:text-4xl text-slate-900 dark:text-white tracking-tight">
          Sell Products, Bulk Machinery &amp; Engineering Services
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
          Start free and scale effortlessly with transparent annual growth plans modeled for high-conversion B2B procurement and B2C retail velocity.
        </p>
      </div>

      {/* 4-Tier Modern Plan Comparison */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 pt-3 items-stretch">
        {SELLER_TIERS.map((tier) => (
          <div
            key={tier.name}
            className={`relative rounded-2xl p-6 flex flex-col justify-between border transition-all duration-200 ${
              tier.featured
                ? "bg-gradient-to-b from-[#0A1628] via-[#11244E] to-[#0B1732] text-white border-[#F59E0B]/60 shadow-[0_22px_54px_rgba(10,22,40,0.3)] ring-2 ring-[#F59E0B]/30"
                : "bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md hover:-translate-y-0.5"
            }`}
          >
            <div className={`absolute inset-x-0 top-0 h-1.5 rounded-t-2xl bg-gradient-to-r ${tier.accent}`} aria-hidden="true" />
            {tier.featured && (
              <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 bg-gradient-to-r from-[#FF9933] to-[#F59E0B] text-slate-950 text-[10px] font-extrabold uppercase tracking-wider px-3.5 py-1 rounded-full shadow-md whitespace-nowrap">
                <Crown size={11} /> {tier.badge}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2 mb-1 pt-1">
                <h2 className={`font-display font-bold text-lg ${tier.featured ? "text-white" : "text-slate-900 dark:text-white"}`}>
                  {tier.name}
                </h2>
                {!tier.featured && (
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {tier.badge}
                  </span>
                )}
              </div>
              <p className={`text-xs mb-4 leading-relaxed ${tier.featured ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>
                {tier.summary}
              </p>

              <div className="pb-4 mb-4 border-b border-slate-200/70 dark:border-slate-800">
                <span className="font-display font-extrabold text-3xl">{tier.price}</span>
                <span className={`text-xs ml-1 ${tier.featured ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>
                  {tier.period}
                </span>
              </div>

              <ul className={`space-y-2.5 text-xs mb-6 ${tier.featured ? "text-slate-200" : "text-slate-600 dark:text-slate-300"}`}>
                {tier.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <Check size={14} className={tier.featured ? "text-emerald-400 shrink-0 mt-0.5" : "text-emerald-600 shrink-0 mt-0.5"} />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <Link
              to={actionPath}
              className={`w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition ${
                tier.featured
                  ? "bg-gradient-to-r from-[#FF9933] to-[#F97316] hover:brightness-105 text-slate-950 shadow-lg"
                  : "bg-[#0F172A] hover:bg-brand-blue text-white dark:bg-brand-blue dark:hover:bg-blue-600"
              }`}
            >
              <span>{user?.role === "SELLER" ? "Manage in Dashboard" : "Get Started"}</span>
              <ArrowRight size={14} />
            </Link>
          </div>
        ))}
      </div>

      {/* Onboarding & Trust Strip */}
      <StartSellingBanner />

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="card p-5 flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
            <ShieldCheck size={20} />
          </span>
          <div>
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">Escrow &amp; GST Tax Compliance</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Automated seller settlement tracking, KYC isolation, and B2B Input Tax Credit ready GST invoices across every order.
            </p>
          </div>
        </div>
        <div className="card p-5 flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-950/50 text-[#F97316] flex items-center justify-center shrink-0">
            <Wrench size={20} />
          </span>
          <div>
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">Sell Services Alongside Machinery</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Publish commissioning packages, calibration inspections, and recurring AMC contracts directly from the same seller dashboard.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
