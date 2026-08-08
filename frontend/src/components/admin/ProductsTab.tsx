import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { Product } from "../../types";

const statusFilters = ["ALL", "PENDING", "ACTIVE", "REJECTED", "DRAFT"] as const;

const statusColors: Record<string, string> = {
  DRAFT: "bg-gray-100 text-gray-500 border-gray-200",
  PENDING: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  ACTIVE: "bg-green-100 text-green-700 border-green-200",
  REJECTED: "bg-brand-red/10 text-brand-red border-brand-red/20",
};

export default function ProductsTab() {
  const [products, setProducts] = useState<Product[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("PENDING");
  const [q, setQ] = useState("");

  function load() {
    api.get("/admin/products", { params: { status, q: q || undefined } }).then((res) => setProducts(res.data));
  }

  useEffect(load, [status]);

  async function decide(id: string, next: "ACTIVE" | "REJECTED") {
    await api.patch(`/admin/products/${id}/status`, { status: next });
    load();
  }

  async function remove(id: string) {
    if (!confirm("Permanently delete this product listing?")) return;
    await api.delete(`/admin/products/${id}`);
    load();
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
        {products.map((p) => (
          <div key={p.id} className="card p-4 flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="font-semibold text-sm flex items-center gap-2">
                {p.name}
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusColors[p.status]}`}>
                  {p.status}
                </span>
              </p>
              <p className="text-xs text-gray-500">
                {p.seller?.companyName} {p.category?.name ? `· ${p.category.name}` : ""}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              {p.status !== "ACTIVE" && (
                <button onClick={() => decide(p.id, "ACTIVE")} className="btn-blue text-xs py-1.5 px-3">
                  Approve
                </button>
              )}
              {p.status !== "REJECTED" && (
                <button
                  onClick={() => decide(p.id, "REJECTED")}
                  className="text-xs py-1.5 px-3 rounded-xl bg-white/50 backdrop-blur-md border border-brand-red/50 text-brand-red font-semibold shadow-glass-sm hover:bg-brand-red hover:text-white hover:border-brand-red transition-all duration-200"
                >
                  Reject
                </button>
              )}
              <button
                onClick={() => remove(p.id)}
                className="text-xs py-1.5 px-3 rounded-xl bg-white/50 backdrop-blur-md border border-gray-300/60 text-gray-500 font-semibold shadow-glass-sm hover:bg-gray-700 hover:text-white transition-all duration-200"
              >
                Delete
              </button>
            </div>
          </div>
        ))}
        {products.length === 0 && <p className="text-sm text-gray-400">No products match this filter.</p>}
      </div>
    </div>
  );
}
