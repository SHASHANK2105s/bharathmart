import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useSeo } from "../utils/useSeo";

export default function Terms() {
  useSeo({
    title: "Terms of Use — BharathMart",
    description: "Marketplace terms governing B2B & B2C transactions, supplier KYC, escrow milestones, and statutory compliance on BharathMart.",
  });
  const [publishedTerms, setPublishedTerms] = useState<any>(null);

  useEffect(() => {
    api.get("/privacy/policies/active").then((res) => {
      const list = Array.isArray(res.data) ? res.data : [];
      const match = list.find((p: any) => p.policyType === "TERMS_OF_SERVICE");
      if (match) setPublishedTerms(match);
    }).catch(() => {});
  }, []);

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <div className="card p-8">
        <h1 className="font-display font-bold text-2xl mb-2">Terms of Use — BharathMart</h1>
        {publishedTerms ? (
          <div className="mb-6 rounded-xl bg-blue-50/70 dark:bg-dark-surface border border-blue-200 dark:border-dark-border p-3 text-xs space-y-1">
            <p className="font-semibold text-brand-blue">
              Active Governance Version: {publishedTerms.version} · Effective {new Date(publishedTerms.effectiveFrom).toLocaleDateString("en-IN")}
            </p>
            <p className="text-brand-text/80">{publishedTerms.summary}</p>
            {publishedTerms.content && <p className="text-brand-text/75 whitespace-pre-line pt-1">{publishedTerms.content}</p>}
          </div>
        ) : (
          <p className="text-xs text-gray-400 mb-6">Standard marketplace terms governing B2B &amp; B2C transactions</p>
        )}
        <div className="space-y-4 text-sm text-brand-text/80 leading-relaxed">
          <p>
            By accessing BharathMart (B2B wholesale &amp; B2C industrial marketplace), you agree to submit accurate business registration,
            GSTIN, delivery, and billing information and to use inquiries, RFQs, Purchase Requisitions, and direct checkouts solely for lawful commerce.
          </p>
          <p>
            BharathMart facilitates marketplace discovery, verified supplier storefronts, escrow milestone workflows, and Razorpay/UPI settlements
            operated strictly in INR (₹) subject to RBI, GST, and Indian e-commerce laws.
          </p>
          <p>
            Sellers are solely responsible for listing authenticity, HSN classification, statutory certifications (BIS/OEM/brand authorizations),
            pricing, and order fulfilment. BharathMart reserves the right to moderate or suspend storefronts, reviews, or listings in breach of policy.
          </p>
          <p className="text-xs text-gray-500 pt-4 border-t border-black/10 dark:border-white/10">
            Notice: Final statutory entity incorporation details, Nodal/Escrow bank identifiers, and signatory designations must be finalized
            with legal counsel before commercial public rollout (see V5 Compliance Gap Report).
          </p>
        </div>
      </div>
    </div>
  );
}
