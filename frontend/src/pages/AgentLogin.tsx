import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

// Dedicated login portal for BharathMart Service Agents (field/sourcing/
// verification agents) — separate from the buyer/seller Login page so agents
// have their own branded entry point, IndiaMart-style. Hits the same
// /auth/login endpoint; the backend already knows this user's role.
export default function AgentLogin() {
  const [mode, setMode] = useState<"password" | "otp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [error, setError] = useState("");
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await api.post("/auth/login", { email, password });
      if (res.data.user.role !== "AGENT") {
        setError("This account isn't registered as a Service Agent. Use the regular login page instead.");
        return;
      }
      login(res.data.user, res.data.token);
      navigate("/dashboard/agent");
    } catch {
      setError("Invalid email or password.");
    }
  }

  async function requestOtp(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/auth/otp/request", { phone });
      setOtpSent(true);
    } catch {
      setError("Couldn't send OTP. Check the number and try again.");
    }
  }

  async function verifyOtp(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await api.post("/auth/otp/verify", { phone, code });
      if (res.data.user.role !== "AGENT") {
        setError("This account isn't registered as a Service Agent. Use the regular login page instead.");
        return;
      }
      login(res.data.user, res.data.token);
      navigate("/dashboard/agent");
    } catch {
      setError("Invalid or expired OTP.");
    }
  }

  return (
    <div className="max-w-sm mx-auto px-4 py-16">
      <div className="text-center mb-6">
        <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-gold-gradient text-white mb-3">
          Service Agent Portal
        </span>
        <h1 className="font-display font-bold text-2xl mb-1">Agent Login</h1>
        <p className="text-sm text-gray-500">Access your BharathMart Agent dashboard</p>
      </div>

      <div className="flex gap-2 mb-6 p-1 rounded-2xl bg-white/40 backdrop-blur-md border border-white/50">
        <button
          onClick={() => setMode("password")}
          className={`flex-1 py-2 rounded-xl text-sm font-semibold transition-all duration-200 ${
            mode === "password" ? "bg-gold-gradient text-white shadow-glass-sm" : "text-brand-text hover:bg-white/50"
          }`}
        >
          Email
        </button>
        <button
          onClick={() => setMode("otp")}
          className={`flex-1 py-2 rounded-xl text-sm font-semibold transition-all duration-200 ${
            mode === "otp" ? "bg-gold-gradient text-white shadow-glass-sm" : "text-brand-text hover:bg-white/50"
          }`}
        >
          Mobile OTP
        </button>
      </div>

      {mode === "password" ? (
        <form onSubmit={submitPassword} className="card p-6 space-y-3">
          <input
            required
            type="email"
            placeholder="Agent email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input-glass w-full"
          />
          <input
            required
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input-glass w-full"
          />
          {error && <p className="text-brand-red text-xs">{error}</p>}
          <button type="submit" className="w-full py-2.5 rounded-xl font-semibold text-white bg-gold-gradient shadow-glass-sm hover:shadow-glass-hover transition-all">
            Log In
          </button>
        </form>
      ) : (
        <form onSubmit={otpSent ? verifyOtp : requestOtp} className="card p-6 space-y-3">
          <input
            required
            placeholder="Mobile number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={otpSent}
            className="input-glass w-full disabled:opacity-60"
          />
          {otpSent && (
            <input
              required
              placeholder="6-digit OTP"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="input-glass w-full"
            />
          )}
          {error && <p className="text-brand-red text-xs">{error}</p>}
          <button type="submit" className="w-full py-2.5 rounded-xl font-semibold text-white bg-gold-gradient shadow-glass-sm hover:shadow-glass-hover transition-all">
            {otpSent ? "Verify & Log In" : "Send OTP"}
          </button>
          {otpSent && <p className="text-xs text-gray-400">Check the backend server console for the dev OTP code.</p>}
        </form>
      )}

      <p className="text-center text-sm text-gray-500 mt-4">
        New agent?{" "}
        <a href="/agent/signup" className="text-brand-blue font-semibold">
          Register as a Service Agent
        </a>
      </p>
      <p className="text-center text-xs text-gray-400 mt-2">
        Looking for buyer/seller login? <a href="/login" className="underline">Go here</a>
      </p>
    </div>
  );
}
