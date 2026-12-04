import { useEffect, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { api } from "../../api/client";
import { Order } from "../../types";
import { TextAction, StatusBadge, RowIcon } from "./shared";

const statusFilters = ["ALL", "PLACED", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED"] as const;

const statusColors: Record<string, string> = {
  PLACED: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  CONFIRMED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  SHIPPED: "bg-brand-purple/15 text-brand-purple border-brand-purple/25",
  OUT_FOR_DELIVERY: "bg-brand-purple/15 text-brand-purple border-brand-purple/25",
  DELIVERED: "bg-green-100 text-green-700 border-green-200",
  CANCELLED: "bg-brand-red/15 text-brand-red border-brand-red/25",
  RETURN_REQUESTED: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  RETURNED: "bg-gray-100 dark:bg-dark-surface text-gray-500 dark:text-dark-textMuted border-gray-200 dark:border-dark-border",
  REFUNDED: "bg-gray-100 dark:bg-dark-surface text-gray-500 dark:text-dark-textMuted border-gray-200 dark:border-dark-border",
};

export default function OrdersTab() {
  const [orders, setOrders] = useState<(Order & { codCollected?: boolean; razorpayTransferId?: string | null })[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("ALL");
  const [paymentMethod, setPaymentMethod] = useState<"ALL" | "ONLINE" | "COD">("ALL");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);

  function load() {
    api
      .get("/admin/orders", {
        params: { status, paymentMethod, q: q.trim() || undefined },
      })
      .then((res) => setOrders(res.data));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, paymentMethod]);

  function toggleOpen(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function reconcileCod(orderId: string) {
    setBusyId(orderId);
    try {
      await api.post(`/admin/orders/${orderId}/reconcile-cod`);
      load();
    } catch (err: any) {
      alert(err?.response?.data?.error || "Failed to reconcile COD funds");
    } finally {
      setBusyId(null);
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
        <select
          value={paymentMethod}
          onChange={(e) => setPaymentMethod(e.target.value as "ALL" | "ONLINE" | "COD")}
          className="input-glass text-xs py-1.5 px-2.5"
        >
          <option value="ALL">All Payments</option>
          <option value="ONLINE">Online / UPI</option>
          <option value="COD">Cash on Delivery</option>
        </select>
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
            placeholder="Order ID, buyer or seller…"
            className="input-glass text-xs py-1.5 px-3 w-48"
          />
          <button type="submit" className="btn-blue text-xs py-1.5 px-3">
            Search
          </button>
        </form>
      </div>

      <div className="space-y-2">
        {orders.map((o) => {
          const isOpen = open.has(o.id);
          return (
            <div key={o.id} className="card p-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon className="bg-brand-red/10 text-brand-red">
                    <ShoppingBag size={16} />
                  </RowIcon>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                      Order #{o.id.slice(-8)}
                      <StatusBadge label={o.status} className={statusColors[o.status]} />
                    </p>
                    <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">
                      {o.buyer?.name} → {o.seller?.companyName} · {new Date(o.createdAt).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {o.paymentMethod === "COD" && !o.codCollected && o.status !== "CANCELLED" && (
                    <button
                      onClick={() => reconcileCod(o.id)}
                      disabled={busyId === o.id}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {busyId === o.id ? "Saving…" : "Mark COD Collected"}
                    </button>
                  )}
                  <p className="font-bold text-brand-blue text-sm">₹{o.totalAmount.toLocaleString("en-IN")}</p>
                  <TextAction variant="primary" onClick={() => toggleOpen(o.id)}>
                    {isOpen ? "Hide items" : `${o.items.length} item(s)`}
                  </TextAction>
                </div>
              </div>

              {isOpen && (
                <div className="mt-3 pt-3 border-t border-white/40 space-y-1.5">
                  {o.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between text-xs text-gray-500 dark:text-dark-textMuted gap-3">
                      <span className="truncate">
                        {item.product?.name ?? "Product"} {item.variantLabel ? `(${item.variantLabel})` : ""} × {item.quantity}
                      </span>
                      <span className="shrink-0 font-medium text-brand-text dark:text-dark-text">₹{(item.price * item.quantity).toLocaleString("en-IN")}</span>
                    </div>
                  ))}
                  {o.trackingNumber && (
                    <p className="text-xs text-gray-400 pt-1">
                      Tracking: {o.trackingNumber} {o.carrier ? `via ${o.carrier}` : ""}
                    </p>
                  )}
                  {o.paymentMethod && <p className="text-xs text-gray-400">Payment: {o.paymentMethod} · {o.paymentStatus}</p>}
                </div>
              )}
            </div>
          );
        })}
        {orders.length === 0 && <p className="text-sm text-gray-400">No orders match this filter.</p>}
      </div>
    </div>
  );
}
