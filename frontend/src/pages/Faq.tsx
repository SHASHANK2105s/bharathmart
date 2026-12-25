import { useSeo } from "../utils/useSeo";

const FAQS = [
  {
    q: "Is BharathMart free for buyers?",
    a: "Yes. Searching, browsing, and sending inquiries is always free for buyers.",
  },
  {
    q: "How do I contact a seller?",
    a: 'Use the "Get Best Price" button on any product, or "Send Inquiry" on a seller\'s storefront page. Sellers respond directly — you\'ll see their reply in your buyer dashboard.',
  },
  {
    q: "What are BharathMart Verified sellers?",
    a: "Sellers who've completed our business verification (GST + company details) get a Verified badge on their storefront and listings.",
  },
  {
    q: "How do seller membership tiers work?",
    a: "Free, Silver, Gold, and Platinum tiers control how many leads a seller receives and how prominently their listings appear in search. See a seller's dashboard for current plan details.",
  },
  {
    q: "Can I buy directly through BharathMart?",
    a: "Most transactions happen off-platform after you connect with a seller, since MOQs and pricing are often negotiated. A direct \"Buy Now\" checkout is available on select listings.",
  },
];

export default function Faq() {
  useSeo({
    title: "Help & Frequently Asked Questions",
    description: "Answers on buyer accounts, GST verification, B2B quotations, escrow orders, and seller plans on BharathMart.",
    canonical: "/faq",
  });
  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <div className="card p-8">
        <h1 className="font-display font-bold text-2xl mb-6">Help / FAQ</h1>
        <div className="space-y-4">
          {FAQS.map((item) => (
            <div key={item.q} className="bg-white/50 backdrop-blur-sm border border-white/40 rounded-xl p-4">
              <h3 className="font-semibold text-sm mb-1">{item.q}</h3>
              <p className="text-sm text-brand-text/80 leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
