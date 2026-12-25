import { Link } from "react-router-dom";
import { useSeo } from "../utils/useSeo";

export default function AccountHelp() {
  useSeo({
    title: "Account Recovery & Help",
    description: "Help resetting passwords, recovering email/mobile access, or appealing suspended accounts on BharathMart.",
    canonical: "/account-help",
  });
  const options = [
    {
      title: "Forgot your password?",
      body: "Reset it with a link sent to your email.",
      cta: "Reset password",
      href: "/forgot-password",
    },
    {
      title: "Lost access to your email or phone?",
      body: "If you can no longer reach the email or number on your account, contact our support team with as much detail as you can — order numbers, business name, or anything that helps us verify it's you.",
      cta: "Contact support",
      href: "/contact",
    },
    {
      title: "Account suspended or banned?",
      body: "If your account was suspended and you'd like to appeal, reach out to support with your account email and we'll take a look.",
      cta: "Contact support",
      href: "/contact",
    },
    {
      title: "Don't have an account yet?",
      body: "Create a free Buyer, Seller, or Service Agent account in a couple of minutes.",
      cta: "Sign up",
      href: "/signup",
    },
  ];

  return (
    <div className="max-w-md mx-auto px-4 py-16">
      <h1 className="font-display font-bold text-2xl mb-1 text-center">Can't access your account?</h1>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted text-center mb-6">Pick whichever matches your situation.</p>

      <div className="space-y-3">
        {options.map((o) => (
          <div key={o.title} className="card p-5">
            <h2 className="font-semibold text-sm mb-1">{o.title}</h2>
            <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-3">{o.body}</p>
            <Link to={o.href} className="text-sm text-brand-blue font-semibold">
              {o.cta} →
            </Link>
          </div>
        ))}
      </div>

      <p className="text-center text-sm text-gray-500 dark:text-dark-textMuted mt-6">
        <Link to="/login" className="text-brand-blue font-semibold">
          Back to log in
        </Link>
      </p>
    </div>
  );
}
