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
  MapPin
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import PasswordInput from "../components/PasswordInput";
import { emailError, newPasswordError, passwordChecks, phoneError } from "../utils/validation";
import { TECHNOPAC_COMPANY } from "../data/technopacData";
import { PortalType } from "./Login";
import EnterpriseVideoBackground from "../components/EnterpriseVideoBackground";
import BharathMartLogo from "../components/BharathMartLogo";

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
    title: "Field Service & Engineer Registration",
    badge: "Automation & Controls Specialist",
    role: "ENGINEER",
    accountType: "B2B",
    destination: "/dashboard/service",
    description: "Register with BharathMart's central service dispatch network for on-site commissioning and breakdown handling.",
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
};

export default function Signup() {
  const [searchParams] = useSearchParams();
  const initialPortal = searchParams.get("portal") || "buyer";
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

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError("");

    if (!agreedToTerms) {
      setError("Please agree to the Terms of Service and Privacy Policy to create an account.");
      return;
    }
    const eErr = emailError(email);
    const pErr = newPasswordError(password);
    if (eErr || pErr) {
      setError(eErr || pErr || "Please verify your input fields.");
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
    <div className="min-h-screen bg-[#04091A] text-slate-100 py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden flex flex-col justify-center">
      {/* Crisp High-Visibility BharathMart Network Background Video */}
      <EnterpriseVideoBackground
        src="/videos/signup-network-bg.mp4"
        texture="none"
        vignette="bharath-auth"
        videoOpacity={0.86}
        priority="high"
        className="absolute inset-0 w-full h-full"
      />

      <div className="max-w-4xl mx-auto w-full relative z-10">
        {/* Brand Bar */}
        <div className="text-center mb-8">
          <Link to="/" className="inline-flex items-center justify-center gap-3 mb-3 group">
            <BharathMartLogo
              variant="icon"
              height={42}
              className="transition-transform duration-300 group-hover:scale-105 shadow-xl rounded-xl"
            />
            <BharathMartLogo variant="full" theme="dark" height={40} className="text-left" />
          </Link>
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
            <span className="text-emerald-400 font-semibold">ISO 9001:2015 &amp; CE Certified</span>
            <span>•</span>
            <span>50,000 Sq. Ft. Coimbatore Works</span>
            <span>•</span>
            <span className="text-[#FF9900] font-semibold">Pan-India B2B &amp; Direct OEM</span>
          </div>
        </div>

        {/* Portal Type Selector */}
        <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-2 mb-6 backdrop-blur-xl">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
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
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg ring-1 ring-white/20"
                      : "bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Icon size={16} className={isSelected ? "text-white" : "text-blue-400"} />
                    {isSelected && <Check size={12} />}
                  </div>
                  <span className="font-bold text-xs capitalize">{pKey === "buyer" ? "Buyer" : pKey === "seller" ? "Seller Store" : `${pKey} Portal`}</span>
                  <span className="text-[10px] text-slate-300 truncate">{p.badge}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Registration Card */}
        <div className="bg-slate-900/90 border border-white/10 rounded-3xl p-6 sm:p-10 backdrop-blur-2xl shadow-2xl">
          <div className="flex items-center gap-3 pb-6 border-b border-white/10 mb-6">
            <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${portal.accent} flex items-center justify-center text-white shadow-lg`}>
              <PortalIcon size={22} />
            </div>
            <div>
              <span className="text-[10px] font-mono uppercase font-bold text-blue-400 tracking-wider block">
                Enterprise Onboarding // {portal.badge}
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-white font-display">
                {portal.title}
              </h2>
            </div>
          </div>

          <p className="text-xs text-slate-300 mb-6 leading-relaxed">
            {portal.description}
          </p>

          {error && (
            <div className="mb-6 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleRegister} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                  Authorized Representative Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full Name / Designation"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                  Company / Factory Facility Name
                </label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Annapoorna Spices Ltd."
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                  Official Work Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="representative@company.com"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                  Direct Phone / WhatsApp
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98432..."
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                  Industry Sector
                </label>
                <select
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="Food & Spices">Food &amp; Spices Processing</option>
                  <option value="Pharmaceuticals">Pharma &amp; Cleanroom Solids</option>
                  <option value="Chemicals & Agro">Chemicals &amp; Agro Commodities</option>
                  <option value="Grains & Seeds">Rice, Grains &amp; 50kg Bags</option>
                  <option value="Liquids & Dairy">Beverages, Oils &amp; Dairy</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                  Plant City
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Coimbatore, Hyderabad..."
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                  State / Country
                </label>
                <input
                  type="text"
                  required
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder="e.g. Tamil Nadu / India"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                Set Account Security Password
              </label>
              <PasswordInput
                value={password}
                onChange={setPassword}
                placeholder="Minimum 8 characters with letters and numbers"
              />
            </div>

            {(activePortal === "buyer" || activePortal === "seller") && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                    Account Mode
                  </label>
                  <select
                    value={accountType}
                    onChange={(e) => setAccountType(e.target.value as "B2B" | "B2C")}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="B2C">Retail / Direct Purchase (B2C)</option>
                    <option value="B2B">Business / Wholesale (B2B)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                    GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    value={gstNo}
                    onChange={(e) => setGstNo(e.target.value.toUpperCase())}
                    maxLength={15}
                    placeholder="e.g. 29ABCDE1234F1Z5"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white font-mono placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                    Referral Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value)}
                    placeholder="Referral code"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2 pt-1 text-xs text-slate-300">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedToTerms}
                  onChange={(e) => setAgreedToTerms(e.target.checked)}
                  className="mt-0.5 rounded text-blue-600"
                />
                <span>
                  I agree to the{" "}
                  <Link to="/terms" className="text-blue-400 underline">
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link to="/privacy" className="text-blue-400 underline">
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer text-slate-400">
                <input
                  type="checkbox"
                  checked={marketingOptIn}
                  onChange={(e) => setMarketingOptIn(e.target.checked)}
                  className="mt-0.5 rounded text-blue-600"
                />
                <span>Receive order updates and procurement alerts via email/WhatsApp.</span>
              </label>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-blue-600 hover:from-emerald-500 hover:to-blue-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <span>{loading ? "Registering Enterprise Account..." : `Complete ${portal.badge} Registration`}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </form>

          {/* Login Link */}
          <div className="mt-8 pt-6 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
            <span>Already have an authorized Technopac account?</span>
            <Link
              to={`/login?portal=${activePortal}`}
              className="text-blue-400 hover:text-blue-300 font-bold flex items-center gap-1"
            >
              <span>Login to {portal.badge}</span>
              <ArrowRight size={12} />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
