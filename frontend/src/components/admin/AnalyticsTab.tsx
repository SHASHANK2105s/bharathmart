import { useMemo } from "react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { IndianRupee, TrendingUp, ShoppingBag, Users, Layers, Award, Download } from "lucide-react";
import { AdminStats } from "../../types";

const BAR_COLORS = ["#1A3FA0", "#6C3EC9", "#059669", "#E63946", "#F59E0B", "#0284C7", "#7C3AED", "#10B981"];

function formatRupee(amount: number) {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

function formatDate(iso: string) {
  try {
    const parts = iso.split("-");
    if (parts.length === 3) {
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      return d.toLocaleDateString("en-IN", { month: "short", day: "numeric" });
    }
    return iso;
  } catch {
    return iso;
  }
}

function getRetentionCellClass(pct: number) {
  if (pct >= 50) return "bg-emerald-500/25 text-emerald-800 dark:text-emerald-300 font-bold";
  if (pct >= 30) return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-medium";
  if (pct >= 15) return "bg-blue-500/15 text-blue-700 dark:text-blue-400";
  if (pct > 0) return "bg-blue-500/10 text-blue-600 dark:text-blue-400";
  return "text-gray-400 dark:text-dark-textMuted";
}

export default function AnalyticsTab({
  stats,
  days = 30,
  onDaysChange,
}: {
  stats: AdminStats | null;
  days?: number;
  onDaysChange?: (d: number) => void;
}) {
  const gmv30d = stats?.gmvLast30Days || [];
  const total30dGMV = useMemo(() => gmv30d.reduce((sum, d) => sum + d.gmv, 0), [gmv30d]);
  const total30dOrders = useMemo(() => gmv30d.reduce((sum, d) => sum + d.orders, 0), [gmv30d]);

  const gmvTrendData = useMemo(() => {
    return gmv30d.map((d) => ({
      ...d,
      formattedDate: formatDate(d.date),
    }));
  }, [gmv30d]);

  if (!stats) {
    return <p className="text-sm text-gray-400">Loading platform analytics…</p>;
  }

  const categories = stats.categoryPerformance || [];
  const cohorts = stats.cohortRetention || [];

  function exportAnalyticsCsv() {
    let csv = `Date,GMV_INR,Orders\n`;
    for (const row of gmv30d) {
      csv += `${row.date},${row.gmv},${row.orders}\n`;
    }
    csv += `\nCategory,GMV_INR,Orders\n`;
    for (const cat of categories) {
      csv += `"${cat.category.replace(/"/g, '""')}",${cat.gmv},${cat.orders}\n`;
    }
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BharathMart_Analytics_${days}d_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Period Selector & CSV Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {[7, 30, 90, 365].map((d) => (
            <button
              key={d}
              onClick={() => onDaysChange?.(d)}
              className={days === d ? "tab-glass-active text-xs" : "tab-glass text-xs"}
            >
              {d === 365 ? "1 Year" : `${d} Days`}
            </button>
          ))}
        </div>
        <button onClick={exportAnalyticsCsv} className="btn-secondary text-xs flex items-center gap-1.5 py-1.5 px-3">
          <Download size={13} /> Export CSV Report
        </button>
      </div>

      {/* Top Level Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="card p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
              <IndianRupee size={16} />
            </div>
            <span className="text-xs text-gray-500 dark:text-dark-textMuted font-medium">All-Time GMV</span>
          </div>
          <p className="font-display font-bold text-2xl">{formatRupee(stats.totalGMV || 0)}</p>
          <p className="text-xs text-gray-400 mt-0.5">Across {stats.totalOrders} total orders</p>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-brand-blue/10 text-brand-blue flex items-center justify-center">
              <TrendingUp size={16} />
            </div>
            <span className="text-xs text-gray-500 dark:text-dark-textMuted font-medium">{days}-Day GMV</span>
          </div>
          <p className="font-display font-bold text-2xl">{formatRupee(total30dGMV)}</p>
          <p className="text-xs text-green-600 font-semibold mt-0.5">
            {total30dOrders} orders in last {days} days
          </p>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-brand-purple/10 text-brand-purple flex items-center justify-center">
              <ShoppingBag size={16} />
            </div>
            <span className="text-xs text-gray-500 dark:text-dark-textMuted font-medium">Active Listings</span>
          </div>
          <p className="font-display font-bold text-2xl">{stats.activeProducts}</p>
          <p className="text-xs text-gray-400 mt-0.5">{stats.activeSellers} verified suppliers</p>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/10 text-cyan-700 flex items-center justify-center">
              <Users size={16} />
            </div>
            <span className="text-xs text-gray-500 dark:text-dark-textMuted font-medium">Total Buyers</span>
          </div>
          <p className="font-display font-bold text-2xl">{stats.totalBuyers}</p>
          <p className="text-xs text-gray-400 mt-0.5">{stats.totalInquiries} B2B inquiries</p>
        </div>
      </div>

      {/* 30-Day GMV & Revenue Trend Area Chart */}
      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="font-semibold text-sm flex items-center gap-1.5">
              <TrendingUp size={15} className="text-brand-blue" />
              Gross Merchandise Value (GMV) Trend — Last {days} Days
            </h3>
            <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">
              Daily platform transaction volume (excluding cancelled orders)
            </p>
          </div>
          <span className="text-xs px-2.5 py-1 rounded-full bg-brand-blue/10 text-brand-blue font-semibold">
            {total30dOrders} Orders · {formatRupee(total30dGMV)}
          </span>
        </div>

        <ResponsiveContainer width="100%" height={260}>
          <AreaChart data={gmvTrendData} margin={{ top: 8, right: 12, left: 10, bottom: 0 }}>
            <defs>
              <linearGradient id="gmvGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1A3FA0" stopOpacity={0.4} />
                <stop offset="100%" stopColor="#1A3FA0" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
            <XAxis
              dataKey="formattedDate"
              tick={{ fontSize: 11, fill: "#6B7280" }}
              axisLine={false}
              tickLine={false}
              interval={4}
            />
            <YAxis
              tick={{ fontSize: 11, fill: "#6B7280" }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
            />
            <Tooltip
              formatter={(val: any, name: string) => [
                name === "gmv" ? formatRupee(Number(val)) : val,
                name === "gmv" ? "Daily GMV" : "Orders Placed",
              ]}
              labelFormatter={(_, payload) => {
                if (payload && payload.length > 0) {
                  return payload[0]?.payload?.date || "";
                }
                return "";
              }}
              contentStyle={{ borderRadius: 8, border: "1px solid #E5E7EB", fontSize: 12 }}
            />
            <Area
              type="monotone"
              dataKey="gmv"
              name="gmv"
              stroke="#1A3FA0"
              strokeWidth={2.4}
              fill="url(#gmvGradient)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Category Performance Breakdown */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-sm flex items-center gap-1.5">
                <Layers size={15} className="text-brand-purple" />
                Category GMV Performance
              </h3>
              <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">
                Top categories ranked by settled order volume
              </p>
            </div>
          </div>

          {categories.length === 0 ? (
            <p className="text-sm text-gray-400 py-12 text-center">No category sales recorded yet.</p>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={categories} layout="vertical" margin={{ left: 10, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 10.5, fill: "#6B7280" }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
                />
                <YAxis
                  dataKey="category"
                  type="category"
                  width={110}
                  tick={{ fontSize: 11, fill: "#374151" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(val: any) => [formatRupee(Number(val)), "Category GMV"]}
                  contentStyle={{ borderRadius: 8, border: "1px solid #E5E7EB", fontSize: 12 }}
                />
                <Bar dataKey="gmv" radius={[0, 6, 6, 0]}>
                  {categories.map((_, i) => (
                    <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card p-5 overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-sm flex items-center gap-1.5">
                <Award size={15} className="text-emerald-600" />
                Category Share &amp; Order Volume
              </h3>
              <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">
                Distribution across platform catalog
              </p>
            </div>
          </div>

          {categories.length === 0 ? (
            <p className="text-sm text-gray-400 py-12 text-center">No category data available.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100 dark:border-dark-border text-gray-500 text-left">
                    <th className="py-2 px-2 font-medium">Category</th>
                    <th className="py-2 px-2 font-medium text-right">GMV</th>
                    <th className="py-2 px-2 font-medium text-right">Orders</th>
                    <th className="py-2 px-2 font-medium text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-dark-border/40">
                  {categories.map((c) => {
                    const sharePct =
                      stats.totalGMV && stats.totalGMV > 0
                        ? Math.round((c.gmv / stats.totalGMV) * 1000) / 10
                        : 0;
                    return (
                      <tr key={c.category} className="hover:bg-gray-50/50 dark:hover:bg-dark-surface2/50">
                        <td className="py-2.5 px-2 font-medium">{c.category}</td>
                        <td className="py-2.5 px-2 text-right font-semibold text-brand-blue">{formatRupee(c.gmv)}</td>
                        <td className="py-2.5 px-2 text-right">{c.orders}</td>
                        <td className="py-2.5 px-2 text-right">
                          <span className="inline-block px-1.5 py-0.5 rounded bg-gray-100 dark:bg-dark-surface2 font-mono">
                            {sharePct}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Buyer Cohort Retention Analysis Matrix */}
      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="font-semibold text-sm flex items-center gap-1.5">
              <Users size={15} className="text-brand-blue" />
              Buyer Cohort Retention Matrix (6 Months)
            </h3>
            <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">
              Tracks repeat ordering behavior of buyer cohorts across consecutive calendar months
            </p>
          </div>
          <span className="text-xs text-gray-400">
            M0: Month of registration · M+1..M+5: Subsequent repeat orders
          </span>
        </div>

        {cohorts.length === 0 ? (
          <p className="text-sm text-gray-400 py-8 text-center">No buyer cohort data to display yet.</p>
        ) : (
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-xs text-center border-collapse">
              <thead>
                <tr className="border-b border-gray-200 dark:border-dark-border bg-gray-50/80 dark:bg-dark-surface2/80">
                  <th className="py-2.5 px-3 text-left font-medium text-gray-600 dark:text-dark-text">Cohort</th>
                  <th className="py-2.5 px-3 font-medium text-gray-600 dark:text-dark-text">Signups</th>
                  <th className="py-2.5 px-3 font-medium text-gray-600 dark:text-dark-text">M0</th>
                  <th className="py-2.5 px-3 font-medium text-gray-600 dark:text-dark-text">M+1</th>
                  <th className="py-2.5 px-3 font-medium text-gray-600 dark:text-dark-text">M+2</th>
                  <th className="py-2.5 px-3 font-medium text-gray-600 dark:text-dark-text">M+3</th>
                  <th className="py-2.5 px-3 font-medium text-gray-600 dark:text-dark-text">M+4</th>
                  <th className="py-2.5 px-3 font-medium text-gray-600 dark:text-dark-text">M+5</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-dark-border/40">
                {cohorts.map((ch) => (
                  <tr key={ch.cohort} className="hover:bg-gray-50/50 dark:hover:bg-dark-surface2/30">
                    <td className="py-2.5 px-3 text-left font-mono font-semibold text-gray-800 dark:text-dark-text">
                      {ch.cohort}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">{ch.size}</td>
                    {[0, 1, 2, 3, 4, 5].map((mIdx) => {
                      const val = ch.retentionByMonth[mIdx];
                      const isFuture = val === undefined;
                      return (
                        <td key={mIdx} className="py-2.5 px-3">
                          {isFuture ? (
                            <span className="text-gray-300 dark:text-dark-surface2 font-mono">—</span>
                          ) : (
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[11.5px] ${getRetentionCellClass(
                                val
                              )}`}
                            >
                              {val}%
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

