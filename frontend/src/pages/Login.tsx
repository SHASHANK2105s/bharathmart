import { FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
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
  Check
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import PasswordInput from "../components/PasswordInput";
import { identifierError, loginPasswordError } from "../utils/validation";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import BharathMartLogo from "../components/BharathMartLogo";
import { AuthBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

export type PortalType = "client" | "service" | "supplier" | "distributor" | "admin";

const ADMIN_CONSOLE_ROLES = new Set([
  "ADMIN",
  "SUPER_ADMIN",
  "FINANCE_ADMIN",
  "FINANCE_OFFICER",
  "MARKETING_MANAGER",
  "DEVOPS_ENGINEER",
  "SECURITY_OFFICER",
  "COMPLIANCE_OFFICER",
  "CATALOGUE_MANAGER",
  "CUSTOMER_SUCCESS_MANAGER",
  "LOGISTICS_MANAGER",
  "WAREHOUSE_MANAGER",
  "PROCUREMENT_MANAGER",
  "INTEGRATION_MANAGER",
  "SUPPORT_AGENT",
]);

interface PortalConfig {
  id: PortalType;
  title: string;
  badge: string;
  role: "BUYER" | "AGENT" | "SELLER" | "ADMIN";
  destination: string;
  description: string;
  icon: typeof Factory;
  accent: string;
}

const PORTALS: Record<PortalType, PortalConfig> = {
  client: {
    id: "client",
    title: "Enterprise Client & Plant Portal",
    badge: "Plant Owners & Line Buyers",
    role: "BUYER",
    destination: "/dashboard/client",
    description: "Access commissioned machinery telemetry, download certified FAT signoffs, P&ID schematics, and re-order genuine OEM spares.",
    icon: Factory,
    accent: "from-blue-600 to-indigo-600",
  },
  service: {
    id: "service",
    title: "Field Service & 24/7 AMC Desk",
    badge: "Controls & Service Engineers",
    role: "AGENT",
    destination: "/dashboard/service",
    description: "Manage Coimbatore emergency breakdown dispatch, track preventive maintenance visits, and inspect live IoT machine alarms.",
    icon: Wrench,
    accent: "from-cyan-600 to-blue-600",
  },
  supplier: {
    id: "supplier",
    title: "OEM Component Supplier Hub",
    badge: "Vendors & Parts Suppliers",
    role: "SELLER",
    destination: "/dashboard/supplier",
    description: "Submit tenders on stainless steel raw materials, pneumatics, and servo drives; manage PO delivery notes and upload MTC certificates.",
    icon: Package,
    accent: "from-emerald-600 to-teal-600",
  },
  distributor: {
    id: "distributor",
    title: "Global Export & Channel Partner",
    badge: "International Distributors",
    role: "BUYER",
    destination: "/dashboard/distributor",
    description: "Register export automation projects, access IEC customs paperwork, download dealer pricing tiers, and track port consignments.",
    icon: Globe2,
    accent: "from-purple-600 to-indigo-600",
  },
  admin: {
    id: "admin",
    title: "Technopac Works Command Console",
    badge: "Factory Executive Access",
    role: "ADMIN",
    destination: "/admin",
    description: "Supervise 50,000 sq. ft. Coimbatore manufacturing works, production lines, master machinery catalog, and global user identities.",
    icon: ShieldCheck,
    accent: "from-amber-600 to-rose-600",
  },
};

const PORTAL_ALIASES: Record<string, PortalType> = {
  seller: "supplier",
  buyer: "client",
  agent: "service",
};

export default function Login() {
  useSeo({
    title: "Sign In",
    robots: "noindex,nofollow",
  });
  const [searchParams] = useSearchParams();
  const rawPortal = (searchParams.get("portal") || "").toLowerCase();
  const resolvedPortal = (PORTAL_ALIASES[rawPortal] || rawPortal || "client") as PortalType;
  const [activePortal, setActivePortal] = useState<PortalType>(
    PORTALS[resolvedPortal] ? resolvedPortal : "client"
  );
  const redirectUrl = searchParams.get("redirect");

  const [mode, setMode] = useState<"password" | "otp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpDelivered, setOtpDelivered] = useState(false);
  const [otpDeliveryMessage, setOtpDeliveryMessage] = useState("");
  const [otpUserExists, setOtpUserExists] = useState<boolean>(true);
  const [otpName, setOtpName] = useState("");
  const [otpAgreedToTerms, setOtpAgreedToTerms] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  const portal = PORTALS[activePortal] || PORTALS.client;
  const PortalIcon = portal.icon;

  function destinationForRole(role: string): string {
    if (ADMIN_CONSOLE_ROLES.has(role)) return "/admin";
    const explicitPortalParam = searchParams.get("portal");
    if ((explicitPortalParam && PORTALS[explicitPortalParam as PortalType]) || activePortal !== "client") {
      return portal.destination;
    }
    if (role === "SELLER") return "/dashboard/seller";
    if (role === "AGENT") return "/dashboard/agent";
    if (role === "ENGINEER") return "/dashboard/service";
    if (role === "CLIENT") return "/dashboard/client";
    if (role === "SUPPLIER") return "/dashboard/supplier";
    if (role === "DISTRIBUTOR") return "/dashboard/distributor";
    if (role === "AFFILIATE") return "/dashboard/affiliate";
    if (role === "DELIVERY_PARTNER") return "/dashboard/delivery";
    return "/dashboard/buyer";
  }

  function redirectUser(targetDestination?: string) {
    if (redirectUrl && redirectUrl.startsWith("/")) {
      navigate(redirectUrl);
      return;
    }
    navigate(targetDestination || portal.destination);
  }

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await api.post("/auth/login", {
        identifier: email.trim(),
        email: email.trim(),
        password,
      });
      if (res.data?.mfaRequired && res.data?.mfaToken) {
        setMfaToken(res.data.mfaToken);
        return;
      }
      login(res.data.user, res.data.token, res.data.refreshToken);

      // Route according to backend targetDashboard, explicit portal selection, or role
      redirectUser(res.data.user.targetDashboard || destinationForRole(res.data.user.role));
    } catch (err: any) {
      setError(
        err?.response?.data?.error ||
          "Authentication failed. Please verify your official work email or contact Coimbatore support."
      );
    } finally {
      setLoading(false);
    }
  }

  async function submitMfaChallenge(e: FormEvent) {
    e.preventDefault();
    if (!mfaToken) return;
    setError("");
    setLoading(true);
    try {
      const res = await api.post("/auth/mfa/challenge", { mfaToken, code: mfaCode.trim() });
      login(res.data.user, res.data.token, res.data.refreshToken);
      redirectUser(res.data.user.targetDashboard || destinationForRole(res.data.user.role));
    } catch (err: any) {
      setError(err?.response?.data?.error || "Invalid authenticator code.");
    } finally {
      setLoading(false);
    }
  }

  async function requestOtp(e: FormEvent) {
    e.preventDefault();
    setError("");
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Please provide your work email or mobile number.");
      return;
    }
    setLoading(true);
    try {
      const res = await api.post("/auth/otp/request", {
        identifier: trimmed,
        email: trimmed,
      });
      const delivered = Boolean(res.data?.delivered);
      const nextDevCode = res.data?.devCode || null;
      if (!delivered && !nextDevCode) {
        setOtpDelivered(false);
        setDevCode(null);
        setOtpSent(false);
        setError(
          res.data?.error ||
            "Verification OTP could not be delivered because no Email/SMS gateway is configured. Please use Password Login."
        );
        return;
      }
      setOtpDelivered(delivered);
      setDevCode(nextDevCode);
      setOtpDeliveryMessage(res.data?.message || "");
      setOtpUserExists(res.data?.userExists !== false);
      setOtpSent(true);
      setResendCooldown(30);
    } catch (err: any) {
      setError(
        err?.response?.data?.error ||
          "Could not dispatch verification OTP. If email/SMS delivery is unavailable, please use Password Login."
      );
    } finally {
      setLoading(false);
    }
  }

  async function verifyOtp(e: FormEvent) {
    e.preventDefault();
    setError("");
    const cleanCode = code.replace(/\D/g, "").slice(0, 6);
    if (cleanCode.length !== 6) {
      setError("Please enter the complete 6-digit OTP code.");
      return;
    }
    if (!otpUserExists && !otpAgreedToTerms) {
      setError("Please agree to the Terms of Service and Privacy Policy to create your new account.");
      return;
    }
    setLoading(true);
    try {
      const payload: Record<string, unknown> = {
        identifier: email.trim(),
        email: email.trim(),
        code: cleanCode,
      };
      if (!otpUserExists) {
        payload.agreedToTerms = otpAgreedToTerms;
        if (otpName.trim()) payload.name = otpName.trim();
        payload.role = portal.role === "SELLER" ? "SELLER" : portal.role === "AGENT" ? "AGENT" : "BUYER";
      }
      const res = await api.post("/auth/otp/verify", payload);
      if (res.data?.mfaRequired && res.data?.mfaToken) {
        setMfaToken(res.data.mfaToken);
        setOtpSent(false);
        return;
      }
      login(res.data.user, res.data.token, res.data.refreshToken);
      redirectUser(res.data.user.targetDashboard || destinationForRole(res.data.user.role));
    } catch (err: any) {
      setError(err?.response?.data?.error || "Invalid or expired verification code.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthBackground className="py-10 px-4 sm:px-6 lg:px-8 flex flex-col justify-center">
      <div className="max-w-4xl mx-auto w-full">
        {/* Brand Bar over top Deep Navy Band */}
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
            <span>Pan-India B2C, B2B &amp; Services</span>
            <span>•</span>
            <span className="text-orange-300 font-semibold">Verified GSTIN &amp; UPI Protected</span>
          </div>
        </div>

        {/* Portal Selector Strip */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2 mb-6 shadow-md">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-xs">
            {(Object.keys(PORTALS) as PortalType[]).map((pKey) => {
              const p = PORTALS[pKey];
              const Icon = p.icon;
              const isSelected = activePortal === pKey;
              return (
                <button
                  key={pKey}
                  type="button"
                  onClick={() => {
                    setActivePortal(pKey);
                    setError("");
                  }}
                  className={`p-2.5 rounded-xl text-left transition flex flex-col gap-1 ${
                    isSelected
                      ? "bg-[#0F172A] text-white shadow-sm ring-1 ring-brand-blue/30 dark:bg-brand-blue"
                      : "bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Icon size={16} className={isSelected ? "text-[#F97316]" : "text-brand-blue dark:text-blue-400"} />
                    {isSelected && <Check size={12} />}
                  </div>
                  <span className="font-bold text-[11px] leading-tight line-clamp-1">{p.title.split(" ")[0]} Portal</span>
                  <span className={`text-[9px] truncate ${isSelected ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>{p.badge}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Login Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-10 shadow-xl text-slate-900 dark:text-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800 mb-6">
            <div className="flex items-center gap-3">
              <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${portal.accent} flex items-center justify-center text-white shadow-sm`}>
                <PortalIcon size={22} />
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase font-bold text-brand-blue dark:text-blue-400 tracking-wider block">
                  Target Gateway // {portal.badge}
                </span>
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white font-display">
                  {portal.title}
                </h1>
              </div>
            </div>

            {/* Auth Mode Toggle */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold self-start sm:self-center">
              <button
                type="button"
                onClick={() => setMode("password")}
                className={`px-3 py-1.5 rounded-lg transition ${
                  mode === "password" ? "bg-[#0F172A] text-white shadow-sm dark:bg-brand-blue" : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                Password Login
              </button>
              <button
                type="button"
                onClick={() => setMode("otp")}
                className={`px-3 py-1.5 rounded-lg transition ${
                  mode === "otp" ? "bg-[#0F172A] text-white shadow-sm dark:bg-brand-blue" : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                OTP Verification
              </button>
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

          {mfaToken ? (
            <form onSubmit={submitMfaChallenge} className="space-y-4">
              <div>
                <label htmlFor="login-mfa-code" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Two-Factor Authenticator Code (or Recovery Code)
                </label>
                <input
                  id="login-mfa-code"
                  type="text"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="Enter 6-digit TOTP code"
                  className="input-glass w-full font-mono"
                />
              </div>
              <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-[#1A3FA0] hover:bg-blue-700 text-white font-bold text-xs uppercase tracking-wider">
                {loading ? "Verifying MFA…" : "Verify & Sign In"}
              </button>
              <button type="button" onClick={() => { setMfaToken(null); setMfaCode(""); }} className="w-full text-xs text-slate-500 underline">
                Back to password login
              </button>
            </form>
          ) : mode === "password" ? (
            <form onSubmit={submitPassword} className="space-y-4">
              <div>
                <label htmlFor="login-email-identifier" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Official Work Email or Mobile Number
                </label>
                <div className="relative">
                  <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-email-identifier"
                    type="text"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com or +91 98432..."
                    className="input-glass w-full pl-10 pr-4 py-2.5 text-xs"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300">
                    Security Credentials
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-[11px] text-brand-blue dark:text-blue-400 hover:underline underline-offset-2 font-semibold"
                  >
                    Forgot Password?
                  </Link>
                </div>
                <PasswordInput
                  id="login-password"
                  value={password}
                  onChange={setPassword}
                  placeholder="Enter your authorized portal password"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs uppercase tracking-wider transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <span>{loading ? "Verifying Credentials..." : `Access ${portal.title}`}</span>
                <ArrowRight size={14} />
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              {!otpSent ? (
                <form onSubmit={requestOtp} className="space-y-4">
                  <div>
                    <label htmlFor="login-otp-identifier" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                      Registered Work Email or Phone
                    </label>
                    <input
                      id="login-otp-identifier"
                      type="text"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com or +91 98432..."
                      className="input-glass w-full py-2.5 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-[#1A3FA0] hover:bg-blue-700 text-white font-bold text-xs uppercase tracking-wider transition shadow-sm flex items-center justify-center gap-2"
                  >
                    <span>{loading ? "Generating OTP..." : "Send Verification OTP"}</span>
                    <ArrowRight size={14} />
                  </button>
                </form>
              ) : (
                <form onSubmit={verifyOtp} className="space-y-4">
                  <div
                    className={`p-3.5 rounded-xl text-xs flex flex-col gap-1.5 border ${
                      otpDelivered
                        ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-500/30 dark:text-emerald-300"
                        : "bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-500/30 dark:text-amber-300"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">
                        {otpDelivered ? "Verification Code Dispatched" : "Development Sandbox OTP Active"}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setOtpSent(false);
                          setCode("");
                          setError("");
                        }}
                        className="text-[11px] text-brand-blue dark:text-blue-400 underline font-medium"
                      >
                        Change Contact
                      </button>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 text-[11px]">
                      {otpDelivered
                        ? otpDeliveryMessage || (
                            <>
                              A 6-digit one-time password was sent to{" "}
                              <strong className="text-slate-900 dark:text-white">{email}</strong>.
                            </>
                          )
                        : "External email/SMS delivery is offline in this environment. Use the development code below."}
                    </p>
                    {devCode && (
                      <span className="mt-1 inline-block font-mono bg-white dark:bg-emerald-900/40 px-2 py-0.5 rounded border border-emerald-300 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px]">
                        Dev Sandbox Code: <strong>{devCode}</strong>
                      </span>
                    )}
                  </div>

                  {!otpUserExists && (
                    <div className="space-y-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        New Account Registration ({portal.role === "SELLER" ? "Seller" : portal.role === "AGENT" ? "Agent" : "Buyer"})
                      </p>
                      <input
                        type="text"
                        value={otpName}
                        onChange={(e) => setOtpName(e.target.value)}
                        placeholder="Your Full Name or Company Contact"
                        className="input-glass w-full py-2 text-xs"
                      />
                      <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={otpAgreedToTerms}
                          onChange={(e) => setOtpAgreedToTerms(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300"
                        />
                        <span>I agree to the Terms of Service and Privacy Policy</span>
                      </label>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="login-otp-code" className="text-[11px] uppercase tracking-wider font-bold text-slate-700 dark:text-slate-300">
                        Enter 6-Digit Code
                      </label>
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || loading}
                        onClick={(e) => requestOtp(e)}
                        className={`text-[11px] font-semibold transition ${
                          resendCooldown > 0
                            ? "text-slate-400 cursor-not-allowed"
                            : "text-brand-blue dark:text-blue-400 underline underline-offset-2"
                        }`}
                      >
                        {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend Code"}
                      </button>
                    </div>
                    <input
                      id="login-otp-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="• • • • • •"
                      className="input-glass w-full text-center tracking-[0.5em] font-mono text-xl py-2.5"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setCode("");
                        setError("");
                      }}
                      className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/5 dark:hover:bg-white/10 dark:text-slate-300 font-bold text-xs uppercase tracking-wider transition border border-slate-200 dark:border-white/10"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading || code.replace(/\D/g, "").length !== 6}
                      className="flex-1 py-3 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs uppercase tracking-wider transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <span>{loading ? "Authenticating..." : "Verify & Access Portal"}</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Registration Redirect */}
          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
            <span>New to BharathMart commercial marketplace?</span>
            <Link
              to={`/signup?portal=${activePortal}`}
              className="text-brand-blue dark:text-blue-400 hover:underline font-bold flex items-center gap-1"
            >
              <span>Register New {portal.badge} Account</span>
              <ArrowRight size={12} />
            </Link>
          </div>
        </div>

        {/* Support Helpstrip */}
        <div className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <p>
            Coimbatore Works: 23/1A-2, S.F No. 344/2, Idikarai Road, Sengalipalayam, Coimbatore - 641022
          </p>
          <p>
            Support: <a href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`} className="text-brand-blue dark:text-blue-400 underline">{TECHNOPAC_COMPANY.contact.phonePrimary}</a> • Email: <a href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}`} className="text-brand-blue dark:text-blue-400 underline">{TECHNOPAC_COMPANY.contact.emailPrimary}</a>
          </p>
        </div>
      </div>
    </AuthBackground>
  );
}
