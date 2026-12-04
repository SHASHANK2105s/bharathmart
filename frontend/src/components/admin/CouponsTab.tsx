import { FormEvent, useEffect, useState } from "react";
import { Tag } from "lucide-react";
import { api } from "../../api/client";
import { Coupon } from "../../types";
import { Pill, TextAction, RowIcon } from "./shared";

// Mirrors backend/src/routes/coupon.routes.ts exactly: that router only
// exposes create, list, and a one-way deactivate (no way to reactivate or
// delete via the API) — so this tab doesn't offer a reactivate/delete
// affordance either, rather than show a button that would just 404.
const emptyForm = {
  code: "",
  discountType: "PERCENT" as "PERCENT" | "FLAT",
  discountValue: "",
  minOrderAmount: "",
  usageLimit: "",
  expiresAt: "",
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
        minOrderAmount: form.minOrderAmount ? Number(form.minOrderAmount) : undefined,
        usageLimit: form.usageLimit ? Number(form.usageLimit) : undefined,
        // <input type="date"> gives "YYYY-MM-DD" — the backend's Zod schema
        // wants a full ISO datetime, so pin it to end-of-day UTC rather than
        // midnight, so a coupon is still valid for the whole day it expires.
        expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59.999Z`).toISOString() : undefined,
      });
      setForm(emptyForm);
      load();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Couldn't create coupon.");
    } finally {
      setSubmitting(false);
    }
  }

  async function deactivate(id: string) {
    if (!confirm("Deactivate this coupon? This can't be undone from here.")) return;
    await api.patch(`/coupons/${id}/deactivate`);
    load();
  }

  return (
    <div>
      <form onSubmit={create} className="card p-4 mb-6 grid grid-cols-1 md:grid-cols-3 gap-2">
        <input
          required
          value={form.code}
          onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
          placeholder="Code, e.g. WELCOME10"
          className="input-glass"
        />
        <select
          value={form.discountType}
          onChange={(e) => setForm((f) => ({ ...f, discountType: e.target.value as "PERCENT" | "FLAT" }))}
          className="input-glass"
        >
          <option value="PERCENT">Percent off</option>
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
        <input
          type="number"
          min="0"
          step="0.01"
          value={form.minOrderAmount}
          onChange={(e) => setForm((f) => ({ ...f, minOrderAmount: e.target.value }))}
          placeholder="Min order amount (optional)"
          className="input-glass"
        />
        <input
          type="number"
          min="1"
          step="1"
          value={form.usageLimit}
          onChange={(e) => setForm((f) => ({ ...f, usageLimit: e.target.value }))}
          placeholder="Usage limit (optional)"
          className="input-glass"
        />
        <input
          type="date"
          value={form.expiresAt}
          onChange={(e) => setForm((f) => ({ ...f, expiresAt: e.target.value }))}
          className="input-glass"
          title="Expiry date (optional)"
        />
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
                <p className="font-semibold text-sm font-mono">{c.code}</p>
                <p className="text-xs text-gray-500">
                  {c.discountType === "PERCENT" ? `${c.discountValue}% off` : `₹${c.discountValue} off`}
                  {c.minOrderAmount ? ` · min order ₹${c.minOrderAmount}` : ""}
                  {c.usageLimit ? ` · used ${c.usedCount}/${c.usageLimit}` : ` · used ${c.usedCount} times`}
                  {c.expiresAt ? ` · expires ${new Date(c.expiresAt).toLocaleDateString("en-IN")}` : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <Pill variant={c.active ? "success" : "outline"}>{c.active ? "Active" : "Inactive"}</Pill>
              {c.active && (
                <TextAction variant="danger" onClick={() => deactivate(c.id)}>
                  Deactivate
                </TextAction>
              )}
            </div>
          </div>
        ))}
        {coupons.length === 0 && <p className="text-sm text-gray-400">No coupons yet — create one above.</p>}
      </div>
    </div>
  );
}
