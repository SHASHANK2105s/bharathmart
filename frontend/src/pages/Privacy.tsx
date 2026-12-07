import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useSeo } from "../utils/useSeo";

export default function Privacy() {
  useSeo({
    title: "Privacy Policy & DPDP Act 2023 Compliance — BharathMart",
    description: "DPDP Act 2023 data access, erasure, consent management, and Consumer Protection E-Commerce Rules disclosures on BharathMart.",
  });
  const [publishedPrivacy, setPublishedPrivacy] = useState<any>(null);

  useEffect(() => {
    api.get("/privacy/policies/active").then((res) => {
      const list = Array.isArray(res.data) ? res.data : [];
      const match = list.find((p: any) => p.policyType === "PRIVACY_POLICY");
      if (match) setPublishedPrivacy(match);
    }).catch(() => {});
  }, []);

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <div className="card p-8">
        <h1 className="font-display font-bold text-2xl mb-2">Privacy Policy</h1>
        <p className="text-xs text-gray-400 mb-4">
          {publishedPrivacy
            ? `Published Version: ${publishedPrivacy.version} · Effective: ${new Date(publishedPrivacy.effectiveFrom).toLocaleDateString("en-IN")}`
            : "Last updated: September 2026 · Policy version 2026-09-v1"}
        </p>
        {publishedPrivacy?.summary && (
          <div className="mb-6 rounded-xl bg-blue-50/70 dark:bg-dark-surface border border-blue-200 dark:border-dark-border p-3 text-xs space-y-1">
            <p className="font-semibold text-brand-blue">{publishedPrivacy.title}</p>
            <p className="text-brand-text/80">{publishedPrivacy.summary}</p>
            {publishedPrivacy.content && <p className="text-brand-text/75 whitespace-pre-line pt-1">{publishedPrivacy.content}</p>}
          </div>
        )}

        <div className="space-y-5 text-sm text-brand-text/80 leading-relaxed">
          <section>
            <h2 className="font-semibold text-base mb-1 text-brand-text">What we collect</h2>
            <p>
              Account details you provide (name, email or phone, and for sellers, business/GST details); content
              you create on the platform (inquiries, buy requirements, reviews, questions, chat messages,
              addresses, orders); and limited technical data (device push-notification tokens, if you enable
              them). We do not collect location data beyond the city/address you enter yourself.
            </p>
          </section>

          <section>
            <h2 className="font-semibold text-base mb-1 text-brand-text">How it's shared</h2>
            <p>
              Contact details in an inquiry or buy requirement are shared only with the seller(s) you contact,
              so they can respond. Order details are shared between you and the seller/buyer on that specific
              order, and with our payment processor (Razorpay) to complete payment — we never store your raw
              card number ourselves. We do not sell your personal data to third parties.
            </p>
          </section>

          <section>
            <h2 className="font-semibold text-base mb-1 text-brand-text">Cookies</h2>
            <p>
              We use necessary cookies to keep you logged in and your cart working — the site can't function
              without these. Optional analytics and marketing cookies are only set with your consent, which you
              can give or withdraw anytime from the cookie banner or the <strong>Privacy & Data</strong> tab in
              your account.
            </p>
          </section>

          <section>
            <h2 className="font-semibold text-base mb-1 text-brand-text">
              Your rights under the Digital Personal Data Protection Act, 2023
            </h2>
            <p>As a data principal under the DPDP Act, you can, at any time while logged in:</p>
            <ul className="list-disc pl-5 space-y-1 mt-1">
              <li>
                <strong>Access</strong> a full export of your data — Account → <strong>Privacy & Data</strong> →
                "Download my data".
              </li>
              <li>
                <strong>Correct</strong> your details directly from your account/company profile.
              </li>
              <li>
                <strong>Erase</strong> your account — Account → <strong>Privacy & Data</strong> → "Delete my
                account". This anonymizes your name, email, and phone number immediately. Records you're a
                party to (orders, reviews) stay, since the other party to that transaction has a legitimate
                right to keep their own record of it, but they're no longer linked back to you personally.
              </li>
              <li>
                <strong>Withdraw consent</strong> for analytics/marketing cookies at any time, with no effect on
                necessary account functionality.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="font-semibold text-base mb-1 text-brand-text">Data retention</h2>
            <p>
              We keep account and transaction data for as long as your account is active, plus the period
              required by Indian tax/GST record-keeping law after that. If you delete your account, identifying
              fields are anonymized immediately as described above; the underlying transaction records are kept
              in anonymized form only as long as legally required.
            </p>
          </section>

          <section>
            <h2 className="font-semibold text-base mb-1 text-brand-text">
              Grievance Officer & seller information
            </h2>
            <p>
              Under the Consumer Protection (E-Commerce) Rules, 2020 and the DPDP Act, 2023, grievances about
              how your data is handled, or about a specific order, can be raised with our Grievance Officer:
            </p>
            <p className="mt-1">
              <strong>Grievance Officer</strong>
              <br />
              Email:{" "}
              <a href="mailto:grievance@bharathmart.in" className="text-brand-blue underline">
                grievance@bharathmart.in
              </a>
              <span className="text-xs text-gray-500 ml-2">(Designated grievance redressal mailbox pending statutory officer gazette publication)</span>
              <br />
              We acknowledge grievances within 48 hours and aim to resolve them within 30 days, as required
              under the E-Commerce Rules.
            </p>
            <p className="mt-2">
              Every seller's legal name, registered address, and customer-care contact are shown on their
              storefront page, alongside their listings, as required under the same Rules.
            </p>
          </section>

          <p className="text-xs text-gray-400 pt-4 border-t border-gray-100 dark:border-dark-border">
            This policy describes the platform's actual data-handling behaviour as implemented in the product.
            It is not a substitute for review by qualified legal counsel before a real public launch — in
            particular, the retention periods and Grievance Officer contact above are placeholders that need to
            be confirmed against your actual business registration and support team before going live.
          </p>
        </div>
      </div>
    </div>
  );
}
