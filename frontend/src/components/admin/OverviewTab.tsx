interface Stats {
  totalBuyers: number;
  totalSellers: number;
  totalAgents: number;
  activeSellers: number;
  activeProducts: number;
  totalInquiries: number;
  totalOrders: number;
  pendingSellers: number;
  pendingProducts: number;
  pendingAgents: number;
  openReports: number;
}

export default function OverviewTab({ stats }: { stats: Stats | null }) {
  if (!stats) return <p className="text-sm text-gray-400">Loading stats…</p>;

  const cards: { label: string; value: number; accent?: string }[] = [
    { label: "Buyers", value: stats.totalBuyers },
    { label: "Sellers", value: stats.totalSellers },
    { label: "Service Agents", value: stats.totalAgents },
    { label: "Active Listings", value: stats.activeProducts },
    { label: "Total Orders", value: stats.totalOrders },
    { label: "Total Inquiries", value: stats.totalInquiries },
  ];

  const alerts: { label: string; value: number }[] = [
    { label: "Sellers awaiting approval", value: stats.pendingSellers },
    { label: "Products awaiting approval", value: stats.pendingProducts },
    { label: "Agents awaiting approval", value: stats.pendingAgents },
    { label: "Open reports", value: stats.openReports },
  ];

  return (
    <div>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-8">
        {cards.map((c) => (
          <div key={c.label} className="card p-4 text-center">
            <p className="text-2xl font-bold text-brand-blue">{c.value}</p>
            <p className="text-xs text-gray-500">{c.label}</p>
          </div>
        ))}
      </div>

      <h2 className="font-semibold text-lg mb-3">Needs Your Attention</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {alerts.map((a) => (
          <div
            key={a.label}
            className={`card p-4 text-center ${a.value > 0 ? "border border-brand-red/30" : ""}`}
          >
            <p className={`text-2xl font-bold ${a.value > 0 ? "text-brand-red" : "text-gray-300"}`}>{a.value}</p>
            <p className="text-xs text-gray-500">{a.label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
