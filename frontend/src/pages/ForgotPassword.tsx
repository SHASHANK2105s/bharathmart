import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { emailError } from "../utils/validation";
import { useSeo } from "../utils/useSeo";

export default function ForgotPassword() {
  useSeo({ title: "Forgot Password", robots: "noindex,nofollow" });
  const [email, setEmail] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const emailErr = touched ? emailError(email) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setTouched(true);
    const eErr = emailError(email);
    if (eErr) {
      setError(eErr);
      return;
    }
    setLoading(true);
    try {
      await api.post("/auth/forgot-password", { email: email.trim().toLowerCase() });
      // Always shown regardless of whether the email exists — the backend
      // intentionally gives the same response either way (no account
      // enumeration via this form).
      setSent(true);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-sm mx-auto px-4 py-16">
      <h1 className="font-display font-bold text-2xl mb-1 text-center">Forgot password?</h1>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted text-center mb-6">
        Enter the email on your account and we'll send you a link to reset your password.
      </p>

      {sent ? (
        <div className="card p-6 text-center space-y-3">
          <p className="text-sm text-brand-text dark:text-dark-text">
            If <span className="font-semibold">{email.trim()}</span> has a BharathMart account, a reset link is on
            its way.
          </p>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted">
            Check your inbox (and spam folder). The link expires in 1 hour.
          </p>
        </div>
      ) : (
        <form onSubmit={submit} className="card p-6 space-y-1" noValidate>
          <div className="space-y-1 pb-2">
            <input
              type="email"
              aria-label="Email address"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setTouched(true)}
              className={`input-glass w-full ${emailErr ? "ring-1 ring-brand-red" : ""}`}
            />
            {emailErr && <p className="text-brand-red text-xs">{emailErr}</p>}
          </div>
          {error && <p className="text-brand-red text-xs">{error}</p>}
          <button type="submit" disabled={loading} className="btn-primary w-full disabled:opacity-60">
            {loading ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}

      <p className="text-center text-sm text-gray-500 dark:text-dark-textMuted mt-4">
        Remembered it after all?{" "}
        <Link to="/login" className="text-brand-blue font-semibold">
          Log in
        </Link>
      </p>
      <p className="text-center text-sm mt-2">
        <Link to="/account-help" className="text-brand-blue font-semibold">
          Can&apos;t Access Your Account?
        </Link>
      </p>
    </div>
  );
}
