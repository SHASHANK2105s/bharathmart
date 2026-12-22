import { FormEvent, useEffect, useState } from "react";
import { Tag } from "lucide-react";
import { api } from "../../api/client";
import { Coupon, CouponScope } from "../../types";
import { Pill, TextAction, RowIcon } from "./shared";

const emptyForm = {
  code: "",
  discountType: "PERCENT" as "PERCENT" | "FLAT",
  discountValue: "",
  maxDiscountAmount: "",
  minOrderAmount: "",
  usageLimit: "",
  perUserLimit: "",
  expiresAt: "",
  applicableTo: "ORDER" as CouponScope,
  targetSegment: "ALL_BUYERS",
  bonusLeadCredits: "",
  badgeText: "",
  affiliateCode: "",
  isClippable: false,
  stackable: false,
  firstOrderOnly: false,
  primeOnly: false,
};

export default function CouponsTab() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function load() {
    api.get("/coupons").then((res) => setCoupons(res.data));
  }

  useEffect(load, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await api.post("/coupons", {
        code: form.code.trim(),
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        maxDiscountAmount: form.maxDiscountAmount ? Number(form.maxDiscountAmount) : undefined,
        minOrderAmount: form.minOrderAmount ? Number(form.minOrderAmount) : undefined,
        usageLimit: form.usageLimit ? Number(form.usageLimit) : undefined,
        perUserLimit: form.perUserLimit ? Number(form.perUserLimit) : undefined,
        expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59.999Z`).toISOString() : undefined,
        applicableTo: form.applicableTo,
        targetSegment: form.targetSegment,
        bonusLeadCredits: form.bonusLeadCredits ? Number(form.bonusLeadCredits) : 0,
        badgeText: form.badgeText.trim() || undefined,
        affiliateCode: form.affiliateCode.trim() || undefined,
        isClippable: form.isClippable,
        stackable: form.stackable,
        firstOrderOnly: form.firstOrderOnly,
        primeOnly: form.primeOnly,
      });
      setForm(emptyForm);
      load();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Couldn't create coupon.");
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleActive(id: string) {
    await api.patch(`/coupons/${id}/toggle`);
    load();
  }

  return (
    <div>
      <form onSubmit={create} className="card p-4 mb-6 grid grid-cols-1 md:grid-cols-3 gap-2.5">
        <input
          required
          value={form.code}
          onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
          placeholder="Code, e.g. WELCOME10"
          className="input-glass font-mono"
        />
        <select
          value={form.discountType}
          onChange={(e) => setForm((f) => ({ ...f, discountType: e.target.value as "PERCENT" | "FLAT" }))}
          className="input-glass"
        >
          <option value="PERCENT">Percent off (%)</option>
          <option value="FLAT">Flat amount off (₹)</option>
        </select>
        <input
          required
          type="number"
          min="0"
          step="0.01"
          value={form.discountValue}
          onChange={(e) => setForm((f) => ({ ...f, discountValue: e.target.value }))}
          placeholder={form.discountType === "PERCENT" ? "Discount % (e.g. 10)" : "Discount ₹ (e.g. 200)"}
          className="input-glass"
        />
        <select
          value={form.applicableTo}
          onChange={(e) => setForm((f) => ({ ...f, applicableTo: e.target.value as CouponScope }))}
          className="input-glass"
          title="Coupon scope"
        >
          <option value="ORDER">Scope: B2C/B2B Order</option>
          <option value="SUBSCRIPTION">Scope: Seller Plan &amp; BuyLeads</option>
          <option value="BUYER_PRIME">Scope: Buyer Prime Membership</option>
          <option value="SERVICE">Scope: Services Booking</option>
          <option value="ALL">Scope: All Checkouts</option>
        </select>
        <select
          value={form.targetSegment}
          onChange={(e) => setForm((f) => ({ ...f, targetSegment: e.target.value }))}
          className="input-glass"
          title="Target customer segment"
        >
          <option value="ALL_BUYERS">Audience: All Users</option>
          <option value="NEW_BUYERS">Audience: First-Order Buyers</option>
          <option value="PRIME_ONLY">Audience: Prime Members</option>
          <option value="B2B_VERIFIED">Audience: Verified GST Buyers</option>
          <option value="REPEAT_BUYERS">Audience: Repeat Buyers</option>
        </select>
        <input
          type="number"
          min="0"
          step="0.01"
          value={form.maxDiscountAmount}
          onChange={(e) => setForm((f) => ({ ...f, maxDiscountAmount: e.target.value }))}
          placeholder="Max discount cap ₹ (optional)"
          className="input-glass"
        />
        <input
          type="number"
          min="0"
          step="0.01"
          value={form.minOrderAmount}
          onChange={(e) => setForm((f) => ({ ...f, minOrderAmount: e.target.value }))}
          placeholder="Min order ₹ (optional)"
          className="input-glass"
        />
        <input
          type="number"
          min="1"
          step="1"
          value={form.usageLimit}
          onChange={(e) => setForm((f) => ({ ...f, usageLimit: e.target.value }))}
          placeholder="Global usage limit (optional)"
          className="input-glass"
        />
        <input
          type="number"
          min="1"
          step="1"
          value={form.perUserLimit}
          onChange={(e) => setForm((f) => ({ ...f, perUserLimit: e.target.value }))}
          placeholder="Per-user limit (e.g. 1)"
          className="input-glass"
        />
        <input
          type="date"
          value={form.expiresAt}
          onChange={(e) => setForm((f) => ({ ...f, expiresAt: e.target.value }))}
          className="input-glass"
          title="Expiry date (optional)"
        />
        <input
          value={form.badgeText}
          onChange={(e) => setForm((f) => ({ ...f, badgeText: e.target.value }))}
          placeholder="Clippable badge text (e.g. Save ₹150)"
          className="input-glass"
        />
        <input
          type="number"
          min="0"
          step="1"
          value={form.bonusLeadCredits}
          onChange={(e) => setForm((f) => ({ ...f, bonusLeadCredits: e.target.value }))}
          placeholder="Bonus BuyLead credits (seller plans)"
          className="input-glass"
        />
        <input
          value={form.affiliateCode}
          onChange={(e) => setForm((f) => ({ ...f, affiliateCode: e.target.value }))}
          placeholder="Affiliate / Creator code (optional)"
          className="input-glass"
        />

        <div className="md:col-span-2 flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300 px-1">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isClippable}
              onChange={(e) => setForm((f) => ({ ...f, isClippable: e.target.checked }))}
            />
            Clippable storefront voucher
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={form.stackable}
              onChange={(e) => setForm((f) => ({ ...f, stackable: e.target.checked }))}
            />
            Stackable with Seller Promo
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={form.firstOrderOnly}
              onChange={(e) => setForm((f) => ({ ...f, firstOrderOnly: e.target.checked }))}
            />
            First-order only
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={form.primeOnly}
              onChange={(e) => setForm((f) => ({ ...f, primeOnly: e.target.checked }))}
            />
            Prime only
          </label>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="btn-blue text-sm py-2 px-4 md:col-span-3 justify-self-start disabled:opacity-60"
        >
          {submitting ? "Creating…" : "Create Coupon"}
        </button>
        {error && <p className="text-brand-red text-xs md:col-span-3">{error}</p>}
      </form>

      <div className="space-y-3">
        {coupons.map((c) => (
          <div key={c.id} className="card p-4 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <RowIcon className="bg-purple-100 text-purple-700">
                <Tag size={16} />
              </RowIcon>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="font-semibold text-sm font-mono">{c.code}</p>
                  {c.applicableTo && <Pill variant="outline">{c.applicableTo}</Pill>}
                  {c.isClippable && <Pill variant="success">Clippable</Pill>}
                  {c.stackable && <Pill variant="outline">Stackable</Pill>}
                  {c.primeOnly && <Pill variant="outline">Prime</Pill>}
                  {c.firstOrderOnly && <Pill variant="outline">New Buyer</Pill>}
                  {c.bonusLeadCredits ? <Pill variant="outline">+{c.bonusLeadCredits} BuyLeads</Pill> : null}
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  {c.discountType === "PERCENT" ? `${c.discountValue}% off` : `₹${c.discountValue} off`}
                  {c.maxDiscountAmount ? ` (cap ₹${c.maxDiscountAmount})` : ""}
                  {c.minOrderAmount ? ` · min ₹${c.minOrderAmount}` : ""}
                  {c.perUserLimit ? ` · ${c.perUserLimit}/user` : ""}
                  {c.usageLimit ? ` · used ${c.usedCount}/${c.usageLimit}` : ` · used ${c.usedCount} times`}
                  {c._count?.clippedBy ? ` · ${c._count.clippedBy} clipped` : ""}
                  {c.expiresAt ? ` · expires ${new Date(c.expiresAt).toLocaleDateString("en-IN")}` : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <Pill variant={c.active ? "success" : "outline"}>{c.active ? "Active" : "Paused"}</Pill>
              <TextAction variant={c.active ? "danger" : "primary"} onClick={() => toggleActive(c.id)}>
                {c.active ? "Pause" : "Activate"}
              </TextAction>
            </div>
          </div>
        ))}
        {coupons.length === 0 && <p className="text-sm text-gray-400">No coupons yet — create one above.</p>}
      </div>
    </div>
  );
}
