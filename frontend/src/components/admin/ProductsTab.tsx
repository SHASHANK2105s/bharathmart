import { useEffect, useState } from "react";
import { Package } from "lucide-react";
import { api } from "../../api/client";
import { Product } from "../../types";
import { Pill, TextAction, StatusBadge, RowIcon } from "./shared";

const statusFilters = ["ALL", "PENDING", "ACTIVE", "REJECTED", "DRAFT"] as const;

const statusColors: Record<string, string> = {
  DRAFT: "bg-gray-100 dark:bg-dark-surface text-gray-500 dark:text-dark-textMuted border-gray-200 dark:border-dark-border",
  PENDING: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  ACTIVE: "bg-green-100 text-green-700 border-green-200",
  REJECTED: "bg-brand-red/10 text-brand-red border-brand-red/20",
};

export default function ProductsTab() {
  const [products, setProducts] = useState<Product[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("PENDING");
  const [q, setQ] = useState("");
  const [actionError, setActionError] = useState("");

  function load() {
    setActionError("");
    api
      .get("/admin/products", { params: { status, q: q || undefined } })
      .then((res) => setProducts(res.data))
      .catch((err: any) => setActionError(err?.response?.data?.error || "Failed to load products."));
  }

  useEffect(load, [status]);

  async function decide(id: string, next: "ACTIVE" | "REJECTED") {
    let reason: string | undefined;
    if (next === "REJECTED") {
      const input = window.prompt("Optional rejection reason shown in audit log:");
      if (input === null) return;
      reason = input.trim() || undefined;
    }
    setActionError("");
    try {
      await api.patch(`/admin/products/${id}/status`, { status: next, reason });
      load();
    } catch (err: any) {
      setActionError(err?.response?.data?.error || "Failed to update product status.");
    }
  }

  async function remove(id: string) {
    if (!confirm("Permanently delete this product listing?")) return;
    try {
      await api.delete(`/admin/products/${id}`);
      load();
    } catch (err: any) {
      alert(err?.response?.data?.error || "Couldn't delete this product.");
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex gap-1.5 flex-wrap">
          {statusFilters.map((s) => (
            <button key={s} onClick={() => setStatus(s)} className={status === s ? "tab-glass-active" : "tab-glass"}>
              {s === "ALL" ? "All" : s.charAt(0) + s.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load();
          }}
          className="ml-auto flex gap-2"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search product name…"
            className="input-glass text-sm py-2 px-3 w-56"
          />
          <button type="submit" className="btn-blue text-xs py-2 px-4">
            Search
          </button>
        </form>
      </div>

      <div className="space-y-3">
        {actionError && (
          <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{actionError}</p>
        )}
        {products.map((p) => (
          <div key={p.id} className="card p-4 flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <RowIcon className="bg-green-100 text-green-700">
                <Package size={16} />
              </RowIcon>
              <div className="min-w-0">
                <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                  {p.name}
                  <StatusBadge label={p.status} className={statusColors[p.status]} />
                </p>
                <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">
                  {p.seller?.companyName} {p.category?.name ? `· ${p.category.name}` : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {p.status !== "ACTIVE" && (
                <Pill variant="primary" onClick={() => decide(p.id, "ACTIVE")}>
                  Approve
                </Pill>
              )}
              {p.status !== "REJECTED" && (
                <TextAction variant="danger" onClick={() => decide(p.id, "REJECTED")}>
                  Reject
                </TextAction>
              )}
              <TextAction variant="outline" onClick={() => remove(p.id)}>
                Delete
              </TextAction>
            </div>
          </div>
        ))}
        {products.length === 0 && <p className="text-sm text-gray-400">No products match this filter.</p>}
      </div>
    </div>
  );
}
