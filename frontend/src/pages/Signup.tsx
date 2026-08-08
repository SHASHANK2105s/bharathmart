import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

export default function Signup() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"BUYER" | "SELLER">("BUYER");
  const [error, setError] = useState("");
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await api.post("/auth/register", { name, email, phone, password, role });
      login(res.data.user, res.data.token);
      navigate(role === "SELLER" ? "/dashboard/seller" : "/");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Something went wrong.");
    }
  }

  return (
    <div className="max-w-sm mx-auto px-4 py-16">
      <h1 className="font-display font-bold text-2xl mb-1 text-center">Join BharathMart</h1>
      <p className="text-sm text-gray-500 text-center mb-6">Create your free account</p>

      <div className="flex gap-2 mb-6 p-1 rounded-2xl bg-white/40 backdrop-blur-md border border-white/50">
        <button
          type="button"
          onClick={() => setRole("BUYER")}
          className={`flex-1 py-2 rounded-xl text-sm font-semibold transition-all duration-200 ${
            role === "BUYER" ? "bg-hero-gradient text-white shadow-glass-sm" : "text-brand-text hover:bg-white/50"
          }`}
        >
          I'm a Buyer
        </button>
        <button
          type="button"
          onClick={() => setRole("SELLER")}
          className={`flex-1 py-2 rounded-xl text-sm font-semibold transition-all duration-200 ${
            role === "SELLER" ? "bg-premium-gradient text-white shadow-glass-sm" : "text-brand-text hover:bg-white/50"
          }`}
        >
          I'm a Seller
        </button>
      </div>

      <form onSubmit={submit} className="card p-6 space-y-3">
        <input
          required
          placeholder="Full name / Business name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="input-glass w-full"
        />
        <input
          required
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="input-glass w-full"
        />
        <input
          placeholder="Mobile number (optional)"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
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
        <button type="submit" className={role === "SELLER" ? "btn-secondary w-full" : "btn-primary w-full"}>
          Create Account
        </button>
      </form>

      <p className="text-center text-sm text-gray-500 mt-4">
        Already have an account?{" "}
        <a href="/login" className="text-brand-blue font-semibold">
          Log in
        </a>
      </p>
      <p className="text-center text-xs text-gray-400 mt-2">
        Want to work as a Service Agent instead? <a href="/agent/signup" className="underline">Register here</a>
      </p>
    </div>
  );
}
