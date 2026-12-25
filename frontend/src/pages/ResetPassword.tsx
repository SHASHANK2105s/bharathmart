import { FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Check, X } from "lucide-react";
import { api } from "../api/client";
import PasswordInput from "../components/PasswordInput";
import { newPasswordError, passwordChecks } from "../utils/validation";
import { useSeo } from "../utils/useSeo";

export default function ResetPassword() {
  useSeo({ title: "Reset Password", robots: "noindex,nofollow" });
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const checks = passwordChecks(password);
  const passwordErr = touched ? newPasswordError(password) : null;
  const confirmErr = touched && confirm && confirm !== password ? "Passwords don't match" : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setTouched(true);

    if (!token) {
      setError("This reset link is missing its token. Request a new one from the Forgot Password page.");
      return;
    }
    const pwErr = newPasswordError(password);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (confirm !== password) {
      setError("Passwords don't match");
      return;
    }

    setLoading(true);
    try {
      await api.post("/auth/reset-password", { token, password });
      setDone(true);
      setTimeout(() => navigate("/login"), 2500);
    } catch (err: any) {
      setError(err?.response?.data?.error || "This reset link is invalid or has expired.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-sm mx-auto px-4 py-16">
      <h1 className="font-display font-bold text-2xl mb-1 text-center">Reset your password</h1>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted text-center mb-6">Choose a new password for your account.</p>

      {done ? (
        <div className="card p-6 text-center space-y-2">
          <p className="text-sm text-brand-text dark:text-dark-text font-semibold">Password updated!</p>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted">Taking you to the login page…</p>
        </div>
      ) : (
        <form onSubmit={submit} className="card p-6 space-y-1" noValidate>
          {!token && (
            <p className="text-brand-red text-xs pb-2">
              This link is missing its reset token — open it directly from the email, or request a new one.
            </p>
          )}
          <div className="space-y-1 pb-1">
            <PasswordInput
              id="reset-new-password"
              ariaLabel="New password"
              value={password}
              onChange={setPassword}
              onFocus={() => setTouched(true)}
              onBlur={() => setTouched(true)}
              hasError={!!passwordErr}
              placeholder="New password"
              autoComplete="new-password"
            />
            {touched && (
              <ul className="grid grid-cols-1 gap-0.5 pt-1">
                {checks.map((c) => (
                  <li key={c.label} className={`flex items-center gap-1.5 text-[11px] ${c.met ? "text-green-600" : "text-gray-400"}`}>
                    {c.met ? <Check size={12} /> : <X size={12} />}
                    {c.label}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="space-y-1 pb-2">
            <PasswordInput
              id="reset-confirm-password"
              ariaLabel="Confirm new password"
              value={confirm}
              onChange={setConfirm}
              onBlur={() => setTouched(true)}
              hasError={!!confirmErr}
              placeholder="Confirm new password"
              autoComplete="new-password"
            />
            {confirmErr && <p className="text-brand-red text-xs">{confirmErr}</p>}
          </div>
          {error && <p className="text-brand-red text-xs">{error}</p>}
          <button type="submit" disabled={loading} className="btn-primary w-full disabled:opacity-60">
            {loading ? "Updating…" : "Update password"}
          </button>
        </form>
      )}

      <p className="text-center text-sm text-gray-500 dark:text-dark-textMuted mt-4">
        <Link to="/login" className="text-brand-blue font-semibold">
          Back to log in
        </Link>
      </p>
    </div>
  );
}
