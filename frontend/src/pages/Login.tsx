import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

export default function Login() {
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
      login(res.data.user, res.data.token);
      navigate("/");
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
      login(res.data.user, res.data.token);
      navigate("/");
    } catch {
      setError("Invalid or expired OTP.");
    }
  }

  return (
    <div className="max-w-sm mx-auto px-4 py-16">
      <h1 className="font-display font-bold text-2xl mb-1 text-center">Welcome Back</h1>
      <p className="text-sm text-gray-500 text-center mb-6">Log in to BharathMart</p>

      <div className="flex gap-2 mb-6 p-1 rounded-2xl bg-white/40 backdrop-blur-md border border-white/50">
        <button
          onClick={() => setMode("password")}
          className={`flex-1 py-2 rounded-xl text-sm font-semibold transition-all duration-200 ${
            mode === "password" ? "bg-hero-gradient text-white shadow-glass-sm" : "text-brand-text hover:bg-white/50"
          }`}
        >
          Email
        </button>
        <button
          onClick={() => setMode("otp")}
          className={`flex-1 py-2 rounded-xl text-sm font-semibold transition-all duration-200 ${
            mode === "otp" ? "bg-hero-gradient text-white shadow-glass-sm" : "text-brand-text hover:bg-white/50"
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
            placeholder="Email"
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
          <button type="submit" className="btn-primary w-full">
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
          <button type="submit" className="btn-primary w-full">
            {otpSent ? "Verify & Log In" : "Send OTP"}
          </button>
          {otpSent && <p className="text-xs text-gray-400">Check the backend server console for the dev OTP code.</p>}
        </form>
      )}

      <p className="text-center text-sm text-gray-500 mt-4">
        Don't have an account?{" "}
        <a href="/signup" className="text-brand-blue font-semibold">
          Sign up
        </a>
      </p>
      <p className="text-center text-xs text-gray-400 mt-2">
        Are you a Service Agent? <a href="/agent/login" className="underline">Log in here</a>
      </p>
    </div>
  );
}
