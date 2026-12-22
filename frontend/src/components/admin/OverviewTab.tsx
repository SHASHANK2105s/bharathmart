import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { Users, Store, Package, ShoppingBag, MessageSquare, AlertTriangle, IndianRupee, Percent, RotateCcw, ChevronRight } from "lucide-react";
import { AdminStats } from "../../types";
import { KpiCard, SurfaceCard } from "../ui";

export default function OverviewTab({
  stats,
  onNavigateTab,
}: {
  stats: AdminStats | null;
  onNavigateTab?: (tabKey: string) => void;
}) {
  if (!stats) return <p className="text-sm text-slate-400">Loading stats…</p>;

  const alerts: { label: string; value: number; tab: string }[] = [
    { label: "Sellers awaiting approval", value: stats.pendingSellers, tab: "sellers" },
    { label: "Products awaiting approval", value: stats.pendingProducts, tab: "products" },
    { label: "Agents awaiting approval", value: stats.pendingAgents, tab: "agents" },
    { label: "Open reports", value: stats.openReports, tab: "reports" },
    { label: "Open order disputes", value: stats.openDisputes ?? 0, tab: "disputes" },
    { label: "Pending return requests", value: stats.pendingReturns ?? 0, tab: "returns" },
    { label: "Pending payout accounts", value: stats.pendingPayoutAccounts, tab: "payoutAccounts" },
  ];
  const attentionTotal = alerts.reduce((sum, a) => sum + a.value, 0);

  const chartData = stats.ordersLast14Days.map((o, i) => ({
    date: o.date.slice(5),
    orders: o.count,
    newUsers: stats.newUsersLast14Days[i]?.count ?? 0,
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Platform GMV"
          value={`₹${Math.round(stats.totalGMV || 0).toLocaleString("en-IN")}`}
          icon={<IndianRupee size={16} />}
          tone="emerald"
        />
        <KpiCard
          title="Commission Earned"
          value={`₹${Math.round(stats.platformCommission || 0).toLocaleString("en-IN")}`}
          icon={<Percent size={16} />}
          tone="blue"
          onClick={onNavigateTab ? () => onNavigateTab("financeSummary") : undefined}
        />
        <KpiCard
          title="Active / All Sellers"
          value={`${stats.activeSellers} / ${stats.totalSellers}`}
          subtitle={`${stats.totalBuyers} registered buyers`}
          icon={<Store size={16} />}
          tone="default"
          onClick={onNavigateTab ? () => onNavigateTab("sellers") : undefined}
        />
        <KpiCard
          title="Total Orders"
          value={stats.totalOrders}
          subtitle={`${stats.activeProducts} active listings`}
          icon={<ShoppingBag size={16} />}
          tone="orange"
          onClick={onNavigateTab ? () => onNavigateTab("orders") : undefined}
        />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Buyers"
          value={stats.totalBuyers}
          icon={<Users size={16} />}
          onClick={onNavigateTab ? () => onNavigateTab("users") : undefined}
        />
        <KpiCard
          title="Active Listings"
          value={stats.activeProducts}
          icon={<Package size={16} />}
          onClick={onNavigateTab ? () => onNavigateTab("products") : undefined}
        />
        <KpiCard
          title="Cancelled / Refunded"
          value={`${stats.cancelledOrders ?? 0} · ₹${Math.round(stats.refundedAmount || 0).toLocaleString("en-IN")}`}
          icon={<RotateCcw size={16} />}
          tone={(stats.cancelledOrders ?? 0) > 0 ? "red" : "default"}
          onClick={onNavigateTab ? () => onNavigateTab("returns") : undefined}
        />
        <KpiCard
          title="Total Inquiries"
          value={stats.totalInquiries}
          icon={<MessageSquare size={16} />}
        />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <SurfaceCard className="p-5 lg:col-span-2">
          <h2 className="font-semibold text-sm text-slate-900 dark:text-white mb-4">
            Orders &amp; New Signups — Last 14 Days
          </h2>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="orders" name="Orders" stroke="#1A3FA0" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="newUsers" name="New signups" stroke="#F97316" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </SurfaceCard>

        <SurfaceCard className="p-5">
          <h2 className="font-semibold text-sm text-slate-900 dark:text-white mb-4 flex items-center gap-1.5">
            <AlertTriangle size={15} className={attentionTotal > 0 ? "text-red-600" : "text-slate-300"} />
            Needs Your Attention
          </h2>
          {attentionTotal === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Everything is caught up — no pending moderation or escalation queues right now.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {alerts
                .filter((a) => a.value > 0)
                .map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={() => onNavigateTab?.(a.tab)}
                    className="w-full py-2.5 flex items-center justify-between text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60 px-2 -mx-2 rounded-lg transition-colors text-left"
                  >
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{a.label}</span>
                    <span className="inline-flex items-center gap-1 font-bold text-red-600 dark:text-red-400">
                      {a.value}
                      <ChevronRight size={14} className="text-slate-400" />
                    </span>
                  </button>
                ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
}
