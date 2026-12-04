import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { Users, Store, Package, ShoppingBag, MessageSquare, AlertTriangle, IndianRupee, Percent, RotateCcw } from "lucide-react";
import { AdminStats } from "../../types";

export default function OverviewTab({ stats }: { stats: AdminStats | null }) {
  if (!stats) return <p className="text-sm text-gray-400">Loading stats…</p>;

  const cards: { label: string; value: string | number; icon: typeof Users; bg: string; fg: string }[] = [
    { label: "Platform GMV", value: `₹${Math.round(stats.totalGMV || 0).toLocaleString("en-IN")}`, icon: IndianRupee, bg: "bg-emerald-500/15", fg: "text-emerald-700" },
    { label: "Commission Earned", value: `₹${Math.round(stats.platformCommission || 0).toLocaleString("en-IN")}`, icon: Percent, bg: "bg-indigo-500/15", fg: "text-indigo-700" },
    { label: "Buyers", value: stats.totalBuyers, icon: Users, bg: "bg-brand-blue/10", fg: "text-brand-blue" },
    { label: "Active / All Sellers", value: `${stats.activeSellers} / ${stats.totalSellers}`, icon: Store, bg: "bg-brand-purple/10", fg: "text-brand-purple" },
    { label: "Active Listings", value: stats.activeProducts, icon: Package, bg: "bg-green-100", fg: "text-green-700" },
    { label: "Total Orders", value: stats.totalOrders, icon: ShoppingBag, bg: "bg-brand-red/10", fg: "text-brand-red" },
    { label: "Cancelled / Refunded", value: `${stats.cancelledOrders ?? 0} · ₹${Math.round(stats.refundedAmount || 0).toLocaleString("en-IN")}`, icon: RotateCcw, bg: "bg-amber-500/15", fg: "text-amber-700" },
    { label: "Total Inquiries", value: stats.totalInquiries, icon: MessageSquare, bg: "bg-cyan-100", fg: "text-cyan-700" },
  ];

  const alerts: { label: string; value: number }[] = [
    { label: "Sellers awaiting approval", value: stats.pendingSellers },
    { label: "Products awaiting approval", value: stats.pendingProducts },
    { label: "Agents awaiting approval", value: stats.pendingAgents },
    { label: "Open reports", value: stats.openReports },
    { label: "Open order disputes", value: stats.openDisputes ?? 0 },
    { label: "Pending return requests", value: stats.pendingReturns ?? 0 },
    { label: "Pending payout accounts", value: stats.pendingPayoutAccounts },
  ];
  const attentionTotal = alerts.reduce((sum, a) => sum + a.value, 0);

  const chartData = stats.ordersLast14Days.map((o, i) => ({
    date: o.date.slice(5),
    orders: o.count,
    newUsers: stats.newUsersLast14Days[i]?.count ?? 0,
  }));

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="card p-4">
              <div className={`w-9 h-9 rounded-lg ${c.bg} ${c.fg} flex items-center justify-center mb-3`}>
                <Icon size={16} />
              </div>
              <p className="text-xl font-bold truncate">{c.value}</p>
              <p className="text-xs text-gray-500 dark:text-dark-textMuted">{c.label}</p>
            </div>
          );
        })}
      </div>

      <div className="grid lg:grid-cols-3 gap-4 mb-6">
        <div className="card p-5 lg:col-span-2">
          <h2 className="font-semibold text-sm mb-4">Orders & New Signups — Last 14 Days</h2>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="orders" name="Orders" stroke="#1A3FA0" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="newUsers" name="New signups" stroke="#6C3EC9" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold text-sm mb-4 flex items-center gap-1.5">
            <AlertTriangle size={15} className={attentionTotal > 0 ? "text-brand-red" : "text-gray-300"} />
            Needs Your Attention
          </h2>
          {attentionTotal === 0 ? (
            <p className="text-sm text-gray-400">Everything's caught up — no pending approvals right now. 🎉</p>
          ) : (
            <div className="space-y-3">
              {alerts
                .filter((a) => a.value > 0)
                .map((a) => (
                  <div key={a.label} className="flex items-center justify-between text-sm">
                    <span className="text-gray-600 dark:text-dark-textMuted">{a.label}</span>
                    <span className="font-bold text-brand-red">{a.value}</span>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
