import { useEffect, useState } from "react";
import { Check, Truck, PackageCheck, X, Clock } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { Inquiry, Order } from "../types";
import AddressBook from "../components/AddressBook";

const inquiryStatusColors: Record<string, string> = {
  NEW: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  RESPONDED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  CLOSED: "bg-gray-100/60 text-gray-500 border-gray-200/60",
};

// Fixed left-to-right order of the (non-cancelled) fulfillment lifecycle —
// mirrors the OrderStatus enum in schema.prisma minus CANCELLED, which is
// rendered as its own terminal state instead of a step on this line.
const TRACKING_STEPS: { key: Order["status"]; label: string; icon: typeof Clock }[] = [
  { key: "PLACED", label: "Placed", icon: Clock },
  { key: "CONFIRMED", label: "Confirmed", icon: Check },
  { key: "SHIPPED", label: "Shipped", icon: Truck },
  { key: "DELIVERED", label: "Delivered", icon: PackageCheck },
];

function OrderTracking({ order }: { order: Order }) {
  if (order.status === "CANCELLED") {
    return (
      <div className="flex items-center gap-2 text-brand-red text-sm mt-3">
        <X size={16} /> Order cancelled
        {order.cancelledAt && ` on ${new Date(order.cancelledAt).toLocaleDateString("en-IN")}`}
      </div>
    );
  }

  const currentIndex = TRACKING_STEPS.findIndex((s) => s.key === order.status);
  const timestamps: Record<string, string | null | undefined> = {
    PLACED: order.createdAt,
    CONFIRMED: order.confirmedAt,
    SHIPPED: order.shippedAt,
    DELIVERED: order.deliveredAt,
  };

  return (
    <div className="flex items-center mt-4">
      {TRACKING_STEPS.map((step, i) => {
        const Icon = step.icon;
        const done = i <= currentIndex;
        const ts = timestamps[step.key];
        return (
          <div key={step.key} className="flex items-center flex-1 last:flex-none">
            <div className="flex flex-col items-center gap-1">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center border ${
                  done ? "bg-brand-blue border-brand-blue text-white" : "bg-white/50 border-gray-300 text-gray-300"
                }`}
              >
                <Icon size={13} />
              </div>
              <span className={`text-[11px] font-medium ${done ? "text-brand-blue" : "text-gray-400"}`}>
                {step.label}
              </span>
              {ts && <span className="text-[10px] text-gray-400">{new Date(ts).toLocaleDateString("en-IN")}</span>}
            </div>
            {i < TRACKING_STEPS.length - 1 && (
              <div className={`h-0.5 flex-1 mx-1 -mt-5 ${i < currentIndex ? "bg-brand-blue" : "bg-gray-200"}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function BuyerDashboard() {
  const { user } = useAuthStore();
  const [tab, setTab] = useState<"orders" | "inquiries" | "addresses">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);

  useEffect(() => {
    if (user?.role !== "BUYER") return;
    api.get("/orders/me").then((res) => setOrders(res.data));
    api.get("/inquiries/sent").then((res) => setInquiries(res.data));
  }, [user]);

  if (!user || user.role !== "BUYER") {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-400">Please log in as a buyer.</div>;
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <h1 className="font-display font-bold text-2xl mb-4">My Account</h1>

      <div className="flex gap-2 mb-6">
        <button onClick={() => setTab("orders")} className={tab === "orders" ? "tab-glass-active" : "tab-glass"}>
          My Orders ({orders.length})
        </button>
        <button onClick={() => setTab("inquiries")} className={tab === "inquiries" ? "tab-glass-active" : "tab-glass"}>
          My Inquiries ({inquiries.length})
        </button>
        <button onClick={() => setTab("addresses")} className={tab === "addresses" ? "tab-glass-active" : "tab-glass"}>
          Addresses
        </button>
      </div>

      {tab === "orders" && (
        <div className="space-y-4">
          {orders.map((order) => (
            <div key={order.id} className="card p-5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="font-semibold text-sm">Order #{order.id.slice(-8)}</p>
                  <p className="text-xs text-gray-500">
                    {order.seller?.companyName ?? "Seller"} · {new Date(order.createdAt).toLocaleDateString("en-IN")}
                  </p>
                </div>
                <p className="font-bold text-brand-blue text-sm">₹{order.totalAmount.toLocaleString("en-IN")}</p>
              </div>
              <div className="text-xs text-gray-500 mt-2">
                {order.items.map((item) => `${item.product?.name ?? "Item"} x${item.quantity}`).join(", ")}
              </div>
              <OrderTracking order={order} />
            </div>
          ))}
          {orders.length === 0 && <p className="text-sm text-gray-400">You haven't placed any orders yet.</p>}
        </div>
      )}

      {tab === "inquiries" && (
        <div className="space-y-3">
          {inquiries.map((inq) => (
            <div key={inq.id} className="card p-4 flex items-center justify-between">
              <div>
                <p className="font-semibold text-sm">{inq.seller?.companyName}</p>
                {inq.product && <p className="text-xs text-gray-500">Re: {inq.product.name}</p>}
                <p className="text-sm text-brand-text/80 mt-1">{inq.message}</p>
              </div>
              <span
                className={`text-xs font-semibold px-2 py-1 rounded-full shrink-0 backdrop-blur-sm border ${inquiryStatusColors[inq.status]}`}
              >
                {inq.status}
              </span>
            </div>
          ))}
          {inquiries.length === 0 && <p className="text-sm text-gray-400">You haven't sent any inquiries yet.</p>}
        </div>
      )}

      {tab === "addresses" && <AddressBook />}
    </div>
  );
}
