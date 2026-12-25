import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Copy,
  Check,
  ExternalLink,
  Link2,
  MousePointerClick,
  ShoppingBag,
  Sparkles,
  Wallet,
  Award,
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { AlertBanner, KpiCard, PageHeader, SurfaceCard, EmptyState } from "../components/ui";
import { useSeo } from "../utils/useSeo";

interface AffiliateLinkItem {
  id: string;
  productId?: string | null;
  categorySlug?: string | null;
  shortSlug: string;
  label?: string | null;
  clicks: number;
  conversions: number;
  product?: { id: string; name: string; priceFixed?: number | null; priceMin?: number | null } | null;
}

interface AffiliateCommissionItem {
  id: string;
  orderId: string;
  orderAmountInr: number;
  commissionRatePercent: number;
  commissionInr: number;
  status: string;
  payoutRef?: string | null;
  createdAt: string;
}

interface AffiliateProfileData {
  id: string;
  affiliateCode: string;
  channelName: string;
  platformType: string;
  socialOrSiteUrl?: string | null;
  payoutUpiOrBank?: string | null;
  commissionRatePercent: number;
  status: string;
  totalClicks: number;
  totalOrders: number;
  totalEarnedInr: number;
  paidOutInr: number;
  links: AffiliateLinkItem[];
  commissions: AffiliateCommissionItem[];
}

export default function AffiliatePortal() {
  useSeo({ title: "Associates & Affiliate Portal", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [enrolled, setEnrolled] = useState(false);
  const [profile, setProfile] = useState<AffiliateProfileData | null>(null);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Enroll form
  const [channelName, setChannelName] = useState("");
  const [platformType, setPlatformType] = useState<"CONTENT_CREATOR" | "YOUTUBE" | "BLOG_MEDIA" | "CONSULTANT" | "B2B_BROKER">("CONTENT_CREATOR");
  const [socialOrSiteUrl, setSocialOrSiteUrl] = useState("");
  const [payoutInput, setPayoutInput] = useState("");
  const [savingEnroll, setSavingEnroll] = useState(false);

  // Link generator
  const [linkProductId, setLinkProductId] = useState("");
  const [linkCategorySlug, setLinkCategorySlug] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [creatingLink, setCreatingLink] = useState(false);

  async function loadAll() {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [affRes, prodRes] = await Promise.all([
        api.get("/ecosystem/affiliates/me"),
        api.get("/products?limit=25").catch(() => ({ data: [] })),
      ]);
      setEnrolled(Boolean(affRes.data?.enrolled));
      setProfile(affRes.data?.profile || null);
      if (affRes.data?.profile?.payoutUpiOrBank) {
        setPayoutInput(affRes.data.profile.payoutUpiOrBank);
      }
      setProducts(Array.isArray(prodRes.data) ? prodRes.data : prodRes.data?.products || []);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Associates / Affiliate workspace.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [user]);

  async function handleEnroll(e: FormEvent) {
    e.preventDefault();
    setSavingEnroll(true);
    setError("");
    setNotice("");
    try {
      await api.post("/ecosystem/affiliates/enroll", {
        channelName,
        platformType,
        socialOrSiteUrl: socialOrSiteUrl.trim() || undefined,
        payoutUpiOrBank: payoutInput.trim() || undefined,
      });
      setNotice("Associates & Creator partner profile activated.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not enroll partner account.");
    } finally {
      setSavingEnroll(false);
    }
  }

  async function handleCreateLink(e: FormEvent) {
    e.preventDefault();
    setCreatingLink(true);
    setError("");
    setNotice("");
    try {
      await api.post("/ecosystem/affiliates/links", {
        productId: linkProductId || undefined,
        categorySlug: linkCategorySlug.trim() || undefined,
        label: linkLabel.trim() || undefined,
      });
      setLinkLabel("");
      setNotice("Tracked affiliate referral link created.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not create tracked link.");
    } finally {
      setCreatingLink(false);
    }
  }

  async function savePayout(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.post("/ecosystem/affiliates/payout-request", { payoutUpiOrBank: payoutInput });
      setNotice("Payout UPI / Bank details saved for upcoming commission settlements.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to update payout details.");
    }
  }

  function buildShareUrl(link: AffiliateLinkItem) {
    const base = window.location.origin;
    const path = link.productId
      ? `/products/${link.productId}`
      : link.categorySlug
      ? `/category/${link.categorySlug}`
      : "/products";
    return `${base}${path}?aff=${encodeURIComponent(profile?.affiliateCode || "")}&slug=${encodeURIComponent(link.shortSlug)}`;
  }

  function copyText(id: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  if (!user) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <SurfaceCard className="p-8 text-center space-y-4">
          <Award size={36} className="mx-auto text-brand-orange" />
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            BharathMart Associates &amp; Creator Program
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xl mx-auto">
            Earn 4%–8% referral commissions on industrial machinery, packaging supplies, and retail orders shared through your curated links, YouTube reviews, or procurement consultancy.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link to="/signup?portal=affiliate" className="btn-primary px-5 py-2.5 text-sm">
              Join Associates Program
            </Link>
            <Link to="/login?redirect=/dashboard/affiliate" className="btn-glass px-5 py-2.5 text-sm">
              Sign In
            </Link>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <PageHeader
        eyebrow="Amazon Associates & Creator Hub"
        title="BharathMart Associates Portal"
        subtitle="Generate tracked product & category links, preview curated creator picks, and track referral commissions."
        actions={
          profile ? (
            <button
              type="button"
              onClick={() => copyText("code", profile.affiliateCode)}
              className="btn-glass px-3.5 py-2 text-xs font-mono font-bold inline-flex items-center gap-2"
            >
              {copiedId === "code" ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              Code: {profile.affiliateCode}
            </button>
          ) : undefined
        }
      />

      {notice && <AlertBanner tone="success" title="Saved" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Error" message={error} onDismiss={() => setError("")} />}

      {loading ? (
        <SurfaceCard className="p-8 text-center text-sm text-slate-500">Loading Associate Portal...</SurfaceCard>
      ) : !enrolled || !profile ? (
        <SurfaceCard className="p-6 sm:p-8 max-w-2xl">
          <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2 mb-2">
            <Sparkles size={18} className="text-brand-orange" /> Activate Your Associate &amp; Influencer Account
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
            One-step enrollment works seamlessly on your existing BharathMart identity. Zero approval delay to start generating links.
          </p>
          <form onSubmit={handleEnroll} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Channel / Storefront / Consultancy Name *</label>
              <input
                required
                value={channelName}
                onChange={(e) => setChannelName(e.target.value)}
                placeholder="e.g. Bharat Packaging Reviews / Industrial Sourcing Desk"
                className="input-glass w-full"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Partner Type</label>
                <select
                  value={platformType}
                  onChange={(e) => setPlatformType(e.target.value as any)}
                  className="input-glass w-full"
                >
                  <option value="CONTENT_CREATOR">Content Creator / Influencer</option>
                  <option value="YOUTUBE">YouTube / Video Reviewer</option>
                  <option value="BLOG_MEDIA">Industry Blog / Publication</option>
                  <option value="CONSULTANT">Factory / Packaging Consultant</option>
                  <option value="B2B_BROKER">B2B Sourcing Broker</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Website / Social Profile URL</label>
                <input
                  value={socialOrSiteUrl}
                  onChange={(e) => setSocialOrSiteUrl(e.target.value)}
                  placeholder="https://youtube.com/@yourchannel"
                  className="input-glass w-full"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Payout UPI ID or Bank Reference (Optional)</label>
              <input
                value={payoutInput}
                onChange={(e) => setPayoutInput(e.target.value)}
                placeholder="e.g. creator@okicici or HDFC **** 1234"
                className="input-glass w-full"
              />
            </div>
            <button type="submit" disabled={savingEnroll} className="btn-primary px-5 py-2.5 text-sm">
              {savingEnroll ? "Activating..." : "Activate Associate Account"}
            </button>
          </form>
        </SurfaceCard>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              title="Tracked Link Clicks"
              value={profile.totalClicks.toLocaleString("en-IN")}
              subtitle={`${profile.links.length} active links`}
              icon={<MousePointerClick size={17} />}
              tone="blue"
            />
            <KpiCard
              title="Attributed Orders"
              value={profile.totalOrders}
              subtitle={`${profile.commissionRatePercent}% standard rate`}
              icon={<ShoppingBag size={17} />}
              tone="orange"
            />
            <KpiCard
              title="Total Commissions Earned"
              value={`₹${profile.totalEarnedInr.toLocaleString("en-IN")}`}
              subtitle="All time qualified orders"
              icon={<Award size={17} />}
              tone="emerald"
            />
            <KpiCard
              title="Paid Out"
              value={`₹${profile.paidOutInr.toLocaleString("en-IN")}`}
              subtitle={`Balance: ₹${Math.max(0, profile.totalEarnedInr - profile.paidOutInr).toLocaleString("en-IN")}`}
              icon={<Wallet size={17} />}
              tone="default"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <SurfaceCard className="lg:col-span-5 p-5 space-y-4">
              <h2 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Link2 size={16} className="text-brand-blue" /> SiteStripe Link Generator
              </h2>
              <form onSubmit={handleCreateLink} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Target Product (Optional)</label>
                  <select
                    value={linkProductId}
                    onChange={(e) => setLinkProductId(e.target.value)}
                    className="input-glass w-full"
                  >
                    <option value="">All Products Storefront / Custom Category</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                {!linkProductId && (
                  <div>
                    <label className="block font-semibold mb-1">Category Slug (Optional)</label>
                    <input
                      value={linkCategorySlug}
                      onChange={(e) => setLinkCategorySlug(e.target.value)}
                      placeholder="e.g. packing-machines or electronics"
                      className="input-glass w-full"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-semibold mb-1">Campaign Label</label>
                  <input
                    value={linkLabel}
                    onChange={(e) => setLinkLabel(e.target.value)}
                    placeholder="e.g. YouTube Line Walkthrough Oct"
                    className="input-glass w-full"
                  />
                </div>
                <button type="submit" disabled={creatingLink} className="btn-primary w-full py-2 text-xs">
                  {creatingLink ? "Generating..." : "Create Tracked Affiliate Link"}
                </button>
              </form>

              <hr className="border-slate-200 dark:border-slate-800" />

              <form onSubmit={savePayout} className="space-y-2.5 text-xs">
                <label className="block font-bold text-slate-900 dark:text-white">Payout Destination (UPI / Bank)</label>
                <div className="flex gap-2">
                  <input
                    required
                    value={payoutInput}
                    onChange={(e) => setPayoutInput(e.target.value)}
                    placeholder="creator@okaxis"
                    className="input-glass flex-1"
                  />
                  <button type="submit" className="btn-blue px-3.5 text-xs">Save</button>
                </div>
              </form>
            </SurfaceCard>

            <SurfaceCard className="lg:col-span-7 p-5 space-y-4">
              <h2 className="font-bold text-sm text-slate-900 dark:text-white">Your Referral Links &amp; Performance</h2>
              {profile.links.length === 0 ? (
                <EmptyState
                  icon={<Link2 size={24} />}
                  title="No tracking links created yet"
                  description="Use the SiteStripe link generator to create your first attributed product or category link."
                />
              ) : (
                <div className="space-y-2.5">
                  {profile.links.map((lk) => {
                    const url = buildShareUrl(lk);
                    return (
                      <div
                        key={lk.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-900 dark:text-white truncate">
                            {lk.label || lk.product?.name || lk.categorySlug || "Marketplace Storefront Link"}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">{url}</p>
                          <p className="text-[11px] text-slate-500 mt-1">
                            Clicks: <strong className="text-slate-900 dark:text-white">{lk.clicks}</strong> · Conversions: <strong className="text-emerald-600">{lk.conversions}</strong>
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => copyText(lk.id, url)}
                            className="tab-glass text-xs inline-flex items-center gap-1"
                          >
                            {copiedId === lk.id ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                            Copy
                          </button>
                          <a href={url} target="_blank" rel="noreferrer" className="tab-glass text-xs inline-flex items-center gap-1">
                            Open <ExternalLink size={12} />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SurfaceCard>
          </div>

          <SurfaceCard className="p-5 space-y-3">
            <h2 className="font-bold text-sm text-slate-900 dark:text-white">Commission Ledger</h2>
            {profile.commissions.length === 0 ? (
              <p className="text-xs text-slate-500">Orders placed via your ?aff={profile.affiliateCode} links will appear here with automatic payout status tracking.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2 pr-3">Order</th>
                      <th className="py-2 pr-3">Order Value</th>
                      <th className="py-2 pr-3">Rate</th>
                      <th className="py-2 pr-3">Commission</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Payout Ref</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.commissions.map((c) => (
                      <tr key={c.id} className="border-b border-slate-100 dark:border-slate-800">
                        <td className="py-2 pr-3 font-mono">#{c.orderId.slice(-8)}</td>
                        <td className="py-2 pr-3">₹{c.orderAmountInr.toLocaleString("en-IN")}</td>
                        <td className="py-2 pr-3">{c.commissionRatePercent}%</td>
                        <td className="py-2 pr-3 font-bold text-emerald-700">₹{c.commissionInr.toLocaleString("en-IN")}</td>
                        <td className="py-2 pr-3 font-semibold">{c.status}</td>
                        <td className="py-2 font-mono text-slate-500">{c.payoutRef || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SurfaceCard>
        </>
      )}
    </div>
  );
}
