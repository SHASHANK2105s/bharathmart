import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

// Dedicated registration portal for BharathMart Service Agents — a distinct
// role from Buyer/Seller (freelance sourcing/verification/local-facilitation
// agents), mirroring IndiaMart's separate "Channel Partner" signup. Always
// registers with role: "AGENT" and collects agent-specific profile fields.
export default function AgentSignup() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [serviceArea, setServiceArea] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [error, setError] = useState("");
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await api.post("/auth/register", {
        name,
        email,
        phone,
        password,
        role: "AGENT",
        serviceArea,
        city,
        state,
      });
      login(res.data.user, res.data.token);
      navigate("/dashboard/agent");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Something went wrong.");
    }
  }

  return (
    <div className="max-w-sm mx-auto px-4 py-16">
      <div className="text-center mb-6">
        <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-gold-gradient text-white mb-3">
          Service Agent Portal
        </span>
        <h1 className="font-display font-bold text-2xl mb-1">Become a Service Agent</h1>
        <p className="text-sm text-gray-500">Help buyers and sellers connect, and earn commissions</p>
      </div>

      <form onSubmit={submit} className="card p-6 space-y-3">
        <input
          required
          placeholder="Full name"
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
          required
          placeholder="Mobile number"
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

        <div className="pt-2 border-t border-white/50">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Agent details</p>
          <select
            required
            value={serviceArea}
            onChange={(e) => setServiceArea(e.target.value)}
            className="input-glass w-full mb-3"
          >
            <option value="" disabled>
              Service you provide
            </option>
            <option value="Sourcing">Sourcing agent</option>
            <option value="Quality Inspection">Quality inspection</option>
            <option value="Logistics">Logistics & shipping</option>
            <option value="Verification">Buyer/seller verification</option>
            <option value="Local Facilitation">Local facilitation</option>
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="input-glass w-full"
            />
            <input
              required
              placeholder="State"
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="input-glass w-full"
            />
          </div>
        </div>

        {error && <p className="text-brand-red text-xs">{error}</p>}
        <button type="submit" className="w-full py-2.5 rounded-xl font-semibold text-white bg-gold-gradient shadow-glass-sm hover:shadow-glass-hover transition-all">
          Register as Agent
        </button>
        <p className="text-[11px] text-gray-400 text-center">
          Your application will be reviewed by our team before your agent profile goes live.
        </p>
      </form>

      <p className="text-center text-sm text-gray-500 mt-4">
        Already an agent?{" "}
        <a href="/agent/login" className="text-brand-blue font-semibold">
          Log in
        </a>
      </p>
      <p className="text-center text-xs text-gray-400 mt-2">
        Signing up as a buyer or seller instead? <a href="/signup" className="underline">Go here</a>
      </p>
    </div>
  );
}
