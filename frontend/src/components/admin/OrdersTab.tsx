import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { Order } from "../../types";

const statusFilters = ["ALL", "PLACED", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED"] as const;

const statusColors: Record<string, string> = {
  PLACED: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  CONFIRMED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  SHIPPED: "bg-brand-purple/15 text-brand-purple border-brand-purple/25",
  DELIVERED: "bg-green-100 text-green-700 border-green-200",
  CANCELLED: "bg-brand-red/15 text-brand-red border-brand-red/25",
};

export default function OrdersTab() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("ALL");

  useEffect(() => {
    api.get("/admin/orders", { params: { status } }).then((res) => setOrders(res.data));
  }, [status]);

  return (
    <div>
      <div className="flex gap-1.5 flex-wrap mb-4">
        {statusFilters.map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={status === s ? "tab-glass-active" : "tab-glass"}>
            {s === "ALL" ? "All" : s.charAt(0) + s.slice(1).toLowerCase()}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {orders.map((o) => (
          <div key={o.id} className="card p-4 flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="font-semibold text-sm">
                Order #{o.id.slice(-8)}{" "}
                <span className={`ml-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusColors[o.status]}`}>
                  {o.status}
                </span>
              </p>
              <p className="text-xs text-gray-500">
                {o.buyer?.name} → {o.seller?.companyName} · {new Date(o.createdAt).toLocaleDateString("en-IN")}
              </p>
              <p className="text-xs text-gray-400">{o.items.length} item(s)</p>
            </div>
            <p className="font-bold text-brand-blue text-sm shrink-0">₹{o.totalAmount.toLocaleString("en-IN")}</p>
          </div>
        ))}
        {orders.length === 0 && <p className="text-sm text-gray-400">No orders match this filter.</p>}
      </div>
    </div>
  );
}
