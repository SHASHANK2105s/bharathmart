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
import { TECHNOPAC_COMPANY } from "../data/technopacData";
import EnterpriseVideoBackground from "../components/EnterpriseVideoBackground";
import BharathMartLogo from "../components/BharathMartLogo";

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

export default function Login() {
  const [searchParams] = useSearchParams();
  const initialPortal = (searchParams.get("portal") as PortalType) || "client";
  const [activePortal, setActivePortal] = useState<PortalType>(
    PORTALS[initialPortal] ? initialPortal : "client"
  );
  const redirectUrl = searchParams.get("redirect");

  const [mode, setMode] = useState<"password" | "otp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpDelivered, setOtpDelivered] = useState(false);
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

      // Route according to chosen portal or user's intrinsic target dashboard
      if (ADMIN_CONSOLE_ROLES.has(res.data.user.role)) {
        navigate("/admin");
      } else {
        redirectUser(portal.destination);
      }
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
      if (ADMIN_CONSOLE_ROLES.has(res.data.user.role)) {
        navigate("/admin");
      } else {
        redirectUser(portal.destination);
      }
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
      setOtpDelivered(!!res.data?.delivered);
      setDevCode(res.data?.devCode || null);
      setOtpSent(true);
      setResendCooldown(30);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not dispatch verification OTP.");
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
    setLoading(true);
    try {
      const res = await api.post("/auth/otp/verify", {
        identifier: email.trim(),
        email: email.trim(),
        code: cleanCode,
      });
      login(res.data.user, res.data.token, res.data.refreshToken);
      if (ADMIN_CONSOLE_ROLES.has(res.data.user.role)) {
        navigate("/admin");
      } else {
        redirectUser(portal.destination);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || "Invalid or expired verification code.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#04091A] text-slate-100 py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden flex flex-col justify-center">
      {/* Crisp High-Visibility BharathMart Industrial Background Video */}
      <EnterpriseVideoBackground
        src="/videos/auth-glass-bg.mp4"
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
            <span className="text-[#FF9900] font-semibold">100% Escrow &amp; UPI Protected</span>
          </div>
        </div>

        {/* Portal Selector Strip */}
        <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-2 mb-6 backdrop-blur-xl">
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
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg ring-1 ring-white/20"
                      : "bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Icon size={16} className={isSelected ? "text-white" : "text-blue-400"} />
                    {isSelected && <Check size={12} />}
                  </div>
                  <span className="font-bold text-[11px] leading-tight line-clamp-1">{p.title.split(" ")[0]} Portal</span>
                  <span className="text-[9px] text-slate-300 truncate">{p.badge}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Login Card */}
        <div className="bg-slate-900/90 border border-white/10 rounded-3xl p-6 sm:p-10 backdrop-blur-2xl shadow-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/10 mb-6">
            <div className="flex items-center gap-3">
              <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${portal.accent} flex items-center justify-center text-white shadow-lg`}>
                <PortalIcon size={22} />
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase font-bold text-blue-400 tracking-wider block">
                  Target Gateway // {portal.badge}
                </span>
                <h2 className="text-lg sm:text-xl font-bold text-white font-display">
                  {portal.title}
                </h2>
              </div>
            </div>

            {/* Auth Mode Toggle */}
            <div className="flex items-center bg-black/40 p-1 rounded-xl border border-white/10 text-xs font-semibold self-start sm:self-center">
              <button
                type="button"
                onClick={() => setMode("password")}
                className={`px-3 py-1.5 rounded-lg transition ${
                  mode === "password" ? "bg-blue-600 text-white shadow" : "text-slate-400 hover:text-white"
                }`}
              >
                Password Login
              </button>
              <button
                type="button"
                onClick={() => setMode("otp")}
                className={`px-3 py-1.5 rounded-lg transition ${
                  mode === "otp" ? "bg-blue-600 text-white shadow" : "text-slate-400 hover:text-white"
                }`}
              >
                OTP Verification
              </button>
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

          {mfaToken ? (
            <form onSubmit={submitMfaChallenge} className="space-y-4">
              <div>
                <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                  Two-Factor Authenticator Code (or Recovery Code)
                </label>
                <input
                  type="text"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="Enter 6-digit TOTP code"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                />
              </div>
              <button type="submit" disabled={loading} className="w-full py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-bold text-xs uppercase tracking-wider">
                {loading ? "Verifying MFA…" : "Verify & Sign In"}
              </button>
              <button type="button" onClick={() => { setMfaToken(null); setMfaCode(""); }} className="w-full text-xs text-slate-400 underline">
                Back to password login
              </button>
            </form>
          ) : mode === "password" ? (
            <form onSubmit={submitPassword} className="space-y-4">
              <div>
                <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                  Official Work Email or Mobile Number
                </label>
                <div className="relative">
                  <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com or +91 98432..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300">
                    Security Credentials
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-[11px] text-blue-400 hover:text-blue-300 underline underline-offset-2"
                  >
                    Forgot Password?
                  </Link>
                </div>
                <PasswordInput
                  value={password}
                  onChange={setPassword}
                  placeholder="Enter your authorized portal password"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-500 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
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
                    <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300 block mb-1.5">
                      Registered Work Email or Phone
                    </label>
                    <input
                      type="text"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com or +91 98432..."
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2"
                  >
                    <span>{loading ? "Generating OTP..." : "Send Verification OTP"}</span>
                    <ArrowRight size={14} />
                  </button>
                </form>
              ) : (
                <form onSubmit={verifyOtp} className="space-y-4">
                  <div className="p-3.5 bg-emerald-950/40 border border-emerald-500/30 rounded-xl text-xs text-emerald-300 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-emerald-200">
                        Verification Code Dispatched
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setOtpSent(false);
                          setCode("");
                          setError("");
                        }}
                        className="text-[11px] text-blue-400 hover:text-blue-300 underline font-medium"
                      >
                        Change Contact
                      </button>
                    </div>
                    <p className="text-slate-300 text-[11px]">
                      A 6-digit one-time password was dispatched to <strong className="text-white">{email}</strong>.
                    </p>
                    {devCode && (
                      <span className="mt-1 inline-block font-mono bg-emerald-900/40 px-2 py-0.5 rounded border border-emerald-500/30 text-emerald-300 text-[11px]">
                        Dev Sandbox Bypass Code: <strong>{devCode}</strong>
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] uppercase tracking-wider font-bold text-slate-300">
                        Enter 6-Digit Code
                      </label>
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || loading}
                        onClick={(e) => requestOtp(e)}
                        className={`text-[11px] font-semibold transition ${
                          resendCooldown > 0
                            ? "text-slate-500 cursor-not-allowed"
                            : "text-blue-400 hover:text-blue-300 underline underline-offset-2"
                        }`}
                      >
                        {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend Code"}
                      </button>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="• • • • • •"
                      className="w-full text-center tracking-[0.5em] font-mono text-xl py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-white focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-inner"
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
                      className="px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-xs uppercase tracking-wider transition border border-white/10"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading || code.replace(/\D/g, "").length !== 6}
                      className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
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
          <div className="mt-8 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
            <span>Don't have an authorized Technopac account yet?</span>
            <Link
              to={`/signup?portal=${activePortal}`}
              className="text-emerald-400 hover:text-emerald-300 font-bold flex items-center gap-1"
            >
              <span>Register New {portal.badge} Account</span>
              <ArrowRight size={12} />
            </Link>
          </div>
        </div>

        {/* Coimbatore Plant Support Helpstrip */}
        <div className="mt-8 text-center text-xs text-slate-400 space-y-1">
          <p>
            Technopac Automation Coimbatore Works: 23/1A-2, S.F No. 344/2, Idikarai Road, Sengalipalayam, Coimbatore - 641022
          </p>
          <p>
            Direct Plant Support: <a href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`} className="text-blue-400 underline">{TECHNOPAC_COMPANY.contact.phonePrimary}</a> • Email: <a href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}`} className="text-blue-400 underline">{TECHNOPAC_COMPANY.contact.emailPrimary}</a>
          </p>
        </div>
      </div>
    </div>
  );
}
