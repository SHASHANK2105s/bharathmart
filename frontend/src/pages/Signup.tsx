import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Factory,
  Wrench,
  Package,
  Globe2,
  ShieldCheck,
  CheckCircle2,
  Lock,
  Mail,
  ArrowRight,
  Sparkles,
  Phone,
  Building2,
  Check,
  MapPin,
  Award,
  Truck
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import PasswordInput from "../components/PasswordInput";
import { emailError, newPasswordError, passwordChecks, phoneError } from "../utils/validation";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { PortalType } from "./Login";
import BharathMartLogo from "../components/BharathMartLogo";
import { AuthBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

import { Role } from "../types";

interface PortalOption {
  id: PortalType;
  title: string;
  badge: string;
  role: Role;
  destination: string;
  description: string;
  icon: typeof Factory;
  accent: string;
}

const PORTAL_OPTIONS: Record<string, PortalOption & { accountType?: "B2B" | "B2C" }> = {
  buyer: {
    id: "client",
    title: "Buyer Account (Retail & B2B)",
    badge: "Shop Products & Post RFQs",
    role: "BUYER",
    accountType: "B2C",
    destination: "/dashboard/buyer",
    description: "Buy industrial & retail products with multi-vendor Buy Box protection, GST invoices, or switch to Business Procurement.",
    icon: Package,
    accent: "from-blue-600 to-cyan-600",
  },
  seller: {
    id: "supplier",
    title: "Seller Storefront Onboarding",
    badge: "Sell B2B Wholesale or B2C Retail",
    role: "SELLER",
    accountType: "B2B",
    destination: "/dashboard/seller",
    description: "Launch your verified BharathMart storefront, receive BuyLeads & RFQs, send branded quotations, and track settlements.",
    icon: Factory,
    accent: "from-emerald-600 to-teal-600",
  },
  client: {
    id: "client",
    title: "Enterprise Client & Plant Registration",
    badge: "Machine Buyer / Plant Manager",
    role: "CLIENT",
    accountType: "B2B",
    destination: "/dashboard/client",
    description: "Onboard your manufacturing facility to access line schematics, download certified FAT reports, and manage OEM spares.",
    icon: Factory,
    accent: "from-blue-600 to-indigo-600",
  },
  service: {
    id: "service",
    title: "Field Service & Engineer Onboarding",
    badge: "Service Partner (Admin Approval Required)",
    role: "AGENT",
    accountType: "B2B",
    destination: "/dashboard/agent",
    description: "Apply to join BharathMart's central service dispatch network for on-site commissioning and breakdown handling.",
    icon: Wrench,
    accent: "from-cyan-600 to-blue-600",
  },
  supplier: {
    id: "supplier",
    title: "OEM Component Supplier Enlistment",
    badge: "Parts / Material Vendor",
    role: "SUPPLIER",
    accountType: "B2B",
    destination: "/dashboard/supplier",
    description: "Enlist your enterprise as an accredited vendor for stainless steel raw materials, pneumatic assemblies, and electronic drives.",
    icon: Package,
    accent: "from-emerald-600 to-teal-600",
  },
  distributor: {
    id: "distributor",
    title: "Global Export & Channel Partner",
    badge: "International Distributor",
    role: "DISTRIBUTOR",
    accountType: "B2B",
    destination: "/dashboard/distributor",
    description: "Partner with BharathMart to represent and distribute packaging machinery across your regional territory.",
    icon: Globe2,
    accent: "from-purple-600 to-indigo-600",
  },
  affiliate: {
    id: "client",
    title: "Associates & Creator Program",
    badge: "Earn Referral Commissions",
    role: "AFFILIATE",
    accountType: "B2C",
    destination: "/dashboard/affiliate",
    description: "Monetize product reviews, YouTube channels, or industry consulting with tracked referral links and commission payouts.",
    icon: Award,
    accent: "from-orange-500 to-amber-600",
  },
  delivery: {
    id: "service",
    title: "Flex & Relay Carrier Fleet",
    badge: "Delivery & Transport Partners",
    role: "DELIVERY_PARTNER",
    accountType: "B2B",
    destination: "/dashboard/delivery",
    description: "Onboard cargo vans, mini-trucks, or two-wheelers to claim dispatch loads and log verified Proof of Delivery.",
    icon: Truck,
    accent: "from-sky-600 to-blue-700",
  },
};

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export default function Signup() {
  useSeo({
    title: "Create Account",
    robots: "noindex,nofollow",
  });
  const [searchParams] = useSearchParams();
  const initialPortal = (searchParams.get("portal") || searchParams.get("role") || "buyer").toLowerCase();
  const referralCodeFromUrl = searchParams.get("ref") || "";
  const [activePortal, setActivePortal] = useState<string>(
    PORTAL_OPTIONS[initialPortal] ? initialPortal : "buyer"
  );

  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [industry, setIndustry] = useState("Food & Spices");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [gstNo, setGstNo] = useState("");
  const [accountType, setAccountType] = useState<"B2B" | "B2C">("B2C");
  const [referralCode, setReferralCode] = useState(referralCodeFromUrl);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  const portal = PORTAL_OPTIONS[activePortal] || PORTAL_OPTIONS.buyer;
  const PortalIcon = portal.icon;
  const pwChecks = passwordChecks(password);

  useEffect(() => {
    const paramPortal = (searchParams.get("portal") || searchParams.get("role") || "").toLowerCase();
    if (paramPortal && PORTAL_OPTIONS[paramPortal]) {
      setActivePortal(paramPortal);
    }
  }, [searchParams]);

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError("");

    if (!agreedToTerms) {
      setError("Please agree to the Terms of Service and Privacy Policy to create an account.");
      return;
    }
    const eErr = emailError(email);
    const pErr = newPasswordError(password);
    const mErr =
      activePortal === "service"
        ? phoneError(phone)
        : phone.trim()
        ? phoneError(phone)
        : null;
    const cleanGst = gstNo.trim().toUpperCase();
    const gErr = cleanGst && !GSTIN_REGEX.test(cleanGst) ? "Enter a valid 15-character GSTIN (e.g. 29ABCDE1234F1Z5)" : null;
    if (eErr || mErr || gErr || pErr) {
      setError(eErr || mErr || gErr || pErr || "Please verify your input fields.");
      return;
    }

    setLoading(true);
    try {
      const effectiveAccountType = activePortal === "buyer" || activePortal === "seller" ? accountType : "B2B";
      const res = await api.post("/auth/register", {
        name: name.trim(),
        companyName: companyName.trim() || undefined,
        email: email.trim().toLowerCase(),
        phone: phone.trim() || undefined,
        password,
        role: portal.role,
        serviceArea: city || undefined,
        city: city || undefined,
        state: state || undefined,
        accountType: effectiveAccountType,
        gstNo: gstNo.trim().toUpperCase() || undefined,
        referralCode: referralCode.trim() || undefined,
        agreedToTerms: true,
        marketingOptIn,
      });

      login(res.data.user, res.data.token, res.data.refreshToken);
      navigate(portal.destination);
    } catch (err: any) {
      setError(
        err?.response?.data?.error ||
          "Registration failed. An account with this email may already exist, or check network connectivity."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthBackground className="py-10 px-4 sm:px-6 lg:px-8 flex flex-col justify-center">
      <div className="max-w-4xl mx-auto w-full">
        {/* Brand Bar */}
        <div className="text-center mb-7">
          <Link to="/" className="inline-flex items-center justify-center gap-3 mb-2.5 group">
            <BharathMartLogo
              variant="icon"
              height={42}
              className="transition-transform duration-300 group-hover:scale-105 shadow-lg rounded-xl"
            />
            <BharathMartLogo variant="full" theme="dark" height={40} className="text-left" />
          </Link>
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-200">
            <span className="text-emerald-400 font-semibold">ISO 9001:2015 &amp; CE Certified</span>
            <span>•</span>
            <span>B2C Retail, B2B Wholesale &amp; Services</span>
            <span>•</span>
            <span className="text-orange-300 font-semibold">Pan-India B2B &amp; Verified Sellers</span>
          </div>
        </div>

        {/* Portal Type Selector */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2 mb-6 shadow-md">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-4 gap-2 text-xs">
            {Object.keys(PORTAL_OPTIONS).map((pKey) => {
              const p = PORTAL_OPTIONS[pKey];
              const Icon = p.icon;
              const isSelected = activePortal === pKey;
              return (
                <button
                  key={pKey}
                  type="button"
                  onClick={() => {
                    setActivePortal(pKey);
                    if (p.accountType) setAccountType(p.accountType);
                    setError("");
                  }}
                  className={`p-3 rounded-xl text-left transition flex flex-col gap-1 ${
                    isSelected
                      ? "bg-[#0F172A] text-white shadow-sm dark:bg-brand-blue"
                      : "bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Icon size={16} className={isSelected ? "text-[#F97316]" : "text-brand-blue dark:text-blue-400"} />
                    {isSelected && <Check size={12} />}
                  </div>
                  <span className="font-bold text-xs capitalize">
                    {pKey === "buyer"
                      ? "Buyer"
                      : pKey === "seller"
                      ? "Seller Store"
                      : pKey === "affiliate"
                      ? "Associates"
                      : pKey === "delivery"
                      ? "Delivery Fleet"
                      : `${pKey} Portal`}
                  </span>
                  <span className={`text-[10px] truncate ${isSelected ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>{p.badge}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Registration Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-10 shadow-xl text-slate-900 dark:text-slate-100">
          <div className="flex items-center gap-3 pb-6 border-b border-slate-200 dark:border-slate-800 mb-6">
            <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${portal.accent} flex items-center justify-center text-white shadow-sm`}>
              <PortalIcon size={22} />
            </div>
            <div>
              <span className="text-[10px] font-mono uppercase font-bold text-brand-blue dark:text-blue-400 tracking-wider block">
                Enterprise Onboarding // {portal.badge}
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white font-display">
                {portal.title}
              </h1>
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 mb-6 leading-relaxed">
            {portal.description}
          </p>

          {error && (
            <div className="mb-6 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-300 text-xs flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleRegister} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="signup-name" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Authorized Representative Name
                </label>
                <input
                  id="signup-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full Name / Designation"
                  className="input-glass w-full py-2.5 text-xs"
                />
              </div>

              <div>
                <label htmlFor="signup-company" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Company / Factory Facility Name{activePortal === "buyer" ? " (Optional for Retail)" : ""}
                </label>
                <input
                  id="signup-company"
                  type="text"
                  required={activePortal !== "buyer"}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Annapoorna Spices Ltd."
                  className="input-glass w-full py-2.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="signup-email" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Official Work Email
                </label>
                <input
                  id="signup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="representative@company.com"
                  className="input-glass w-full py-2.5 text-xs"
                />
              </div>

              <div>
                <label htmlFor="signup-phone" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Mobile Number {activePortal === "service" ? "(Required)" : "(Optional)"}
                </label>
                <input
                  id="signup-phone"
                  type="tel"
                  required={activePortal === "service"}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile (e.g. 9843212345)"
                  className="input-glass w-full py-2.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="signup-industry" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Industry Sector
                </label>
                <select
                  id="signup-industry"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="input-glass w-full py-2.5 text-xs"
                >
                  <option value="Food & Spices">Food &amp; Spices Processing</option>
                  <option value="Pharmaceuticals">Pharma &amp; Cleanroom Solids</option>
                  <option value="Chemicals & Agro">Chemicals &amp; Agro Commodities</option>
                  <option value="Grains & Seeds">Rice, Grains &amp; 50kg Bags</option>
                  <option value="Liquids & Dairy">Beverages, Oils &amp; Dairy</option>
                </select>
              </div>

              <div>
                <label htmlFor="signup-city" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Plant City
                </label>
                <input
                  id="signup-city"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Coimbatore, Hyderabad..."
                  className="input-glass w-full py-2.5 text-xs"
                />
              </div>

              <div>
                <label htmlFor="signup-state" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  State / Country
                </label>
                <input
                  id="signup-state"
                  type="text"
                  required
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder="e.g. Tamil Nadu / India"
                  className="input-glass w-full py-2.5 text-xs"
                />
              </div>
            </div>

            <div>
              <label htmlFor="signup-password" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                Set Account Security Password
              </label>
              <PasswordInput
                id="signup-password"
                value={password}
                onChange={setPassword}
                placeholder="Minimum 8 characters with letters and numbers"
                required
              />
              {password.length > 0 && (
                <ul className="mt-2 grid grid-cols-2 gap-1 text-[11px]">
                  {pwChecks.map((c) => (
                    <li
                      key={c.label}
                      className={`flex items-center gap-1 ${
                        c.met ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      <Check size={11} className={c.met ? "opacity-100" : "opacity-30"} />
                      <span>{c.label}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {(activePortal === "buyer" || activePortal === "seller") && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="signup-account-mode" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                    Account Mode
                  </label>
                  <select
                    id="signup-account-mode"
                    value={accountType}
                    onChange={(e) => setAccountType(e.target.value as "B2B" | "B2C")}
                    className="input-glass w-full py-2.5 text-xs"
                  >
                    <option value="B2C">Retail / Direct Purchase (B2C)</option>
                    <option value="B2B">Business / Wholesale (B2B)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="signup-gst" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                    GSTIN (Optional)
                  </label>
                  <input
                    id="signup-gst"
                    type="text"
                    value={gstNo}
                    onChange={(e) => setGstNo(e.target.value.toUpperCase())}
                    maxLength={15}
                    placeholder="e.g. 29ABCDE1234F1Z5"
                    className="input-glass w-full py-2.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="signup-referral" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                    Referral Code (Optional)
                  </label>
                  <input
                    id="signup-referral"
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value)}
                    placeholder="Referral code"
                    className="input-glass w-full py-2.5 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2 pt-1 text-xs text-slate-700 dark:text-slate-300">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedToTerms}
                  onChange={(e) => setAgreedToTerms(e.target.checked)}
                  className="mt-0.5 rounded text-brand-blue"
                />
                <span>
                  I agree to the{" "}
                  <Link to="/terms" className="text-brand-blue dark:text-blue-400 underline">
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link to="/privacy" className="text-brand-blue dark:text-blue-400 underline">
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer text-slate-500 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={marketingOptIn}
                  onChange={(e) => setMarketingOptIn(e.target.checked)}
                  className="mt-0.5 rounded text-brand-blue"
                />
                <span>Receive order updates and procurement alerts via email/WhatsApp.</span>
              </label>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs uppercase tracking-wider transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <span>{loading ? "Registering Enterprise Account..." : `Complete ${portal.badge} Registration`}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </form>

          {/* Login Link */}
          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <span>Already have an authorized BharathMart account?</span>
            <Link
              to={`/login?portal=${activePortal}`}
              className="text-brand-blue dark:text-blue-400 hover:underline font-bold flex items-center gap-1"
            >
              <span>Login to {portal.badge}</span>
              <ArrowRight size={12} />
            </Link>
          </div>
        </div>
      </div>
    </AuthBackground>
  );
}
