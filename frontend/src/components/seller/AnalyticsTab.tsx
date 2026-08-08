import { useEffect, useState } from "react";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, FunnelChart, Funnel, LabelList, Cell,
} from "recharts";
import { Eye, MessageSquare, TrendingUp, Package } from "lucide-react";
import { api } from "../../api/client";
import { SellerAnalytics } from "../../types";

const BAR_COLORS = ["#1A3FA0", "#6C3EC9", "#E63946", "#FFC93C", "#122C74"];

function KpiCard({ icon: Icon, label, value, sub, accent }: { icon: any; label: string; value: string; sub?: string; accent: string }) {
  return (
    <div className="card p-5 flex-1 min-w-[190px]">
      <div className="flex items-center gap-2 mb-2">
        <div className="w-8 h-8 rounded-lg grid place-items-center" style={{ backgroundColor: `${accent}1A` }}>
          <Icon size={16} color={accent} />
        </div>
        <span className="text-xs text-gray-500 font-medium">{label}</span>
      </div>
      <div className="font-display font-bold text-2xl">{value}</div>
      {sub && <div className="text-xs font-semibold text-green-600 mt-1">{sub}</div>}
    </div>
  );
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { month: "short", day: "numeric" });
}

export default function AnalyticsTab() {
  const [data, setData] = useState<SellerAnalytics | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .get("/analytics/seller/me")
      .then((res) => setData(res.data))
      .catch(() => setError(true));
  }, []);

  if (error) {
    return <p className="text-sm text-brand-red">Couldn't load analytics. Is the backend running?</p>;
  }
  if (!data) {
    return <p className="text-sm text-gray-400">Loading analytics…</p>;
  }

  const trend = data.trend.map((t) => ({ ...t, label: fmtDate(t.date) }));
  const funnel = data.funnel.map((f, i) => ({ ...f, fill: BAR_COLORS[i % BAR_COLORS.length] }));

  return (
    <div className="space-y-6">
      <div className="flex gap-4 flex-wrap">
        <KpiCard
          icon={Eye}
          label="Profile Views (30d)"
          value={data.kpis.profileViews.value.toLocaleString("en-IN")}
          sub={`${data.kpis.profileViews.changePct >= 0 ? "↑" : "↓"} ${Math.abs(data.kpis.profileViews.changePct)}% vs prior 30d`}
          accent="#1A3FA0"
        />
        <KpiCard
          icon={MessageSquare}
          label="Inquiries (30d)"
          value={data.kpis.inquiries.value.toLocaleString("en-IN")}
          sub={`${data.kpis.inquiries.changePct >= 0 ? "↑" : "↓"} ${Math.abs(data.kpis.inquiries.changePct)}% vs prior 30d`}
          accent="#E63946"
        />
        <KpiCard icon={TrendingUp} label="Response Rate" value={`${data.kpis.responseRate.value}%`} accent="#6C3EC9" />
        <KpiCard icon={Package} label="Product Views (all time)" value={data.kpis.productViews.value.toLocaleString("en-IN")} accent="#FFC93C" />
      </div>

      <div className="card p-5">
        <h3 className="font-semibold text-sm mb-4">Storefront Views &amp; Inquiries — last 14 days</h3>
        <ResponsiveContainer width="100%" height={230}>
          <AreaChart data={trend} margin={{ left: -20, right: 10 }}>
            <defs>
              <linearGradient id="viewsGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1A3FA0" stopOpacity={0.35} />
                <stop offset="100%" stopColor="#1A3FA0" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="inqGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E63946" stopOpacity={0.35} />
                <stop offset="100%" stopColor="#E63946" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#E7E9F0" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#6B7280" }} axisLine={false} tickLine={false} interval={1} />
            <YAxis tick={{ fontSize: 11, fill: "#6B7280" }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #E7E9F0", fontSize: 12.5 }} />
            <Area type="monotone" dataKey="views" name="Profile Views" stroke="#1A3FA0" fill="url(#viewsGrad)" strokeWidth={2.4} />
            <Area type="monotone" dataKey="inquiries" name="Inquiries" stroke="#E63946" fill="url(#inqGrad)" strokeWidth={2.4} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="card p-5">
          <h3 className="font-semibold text-sm mb-4">Leads by Category</h3>
          {data.categoryLeads.length === 0 ? (
            <p className="text-sm text-gray-400">No category-linked inquiries yet.</p>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={data.categoryLeads} layout="vertical" margin={{ left: 10, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7E9F0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: "#6B7280" }} axisLine={false} tickLine={false} allowDecimals={false} />
                <YAxis dataKey="category" type="category" width={120} tick={{ fontSize: 11.5, fill: "#1F2430" }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #E7E9F0", fontSize: 12.5 }} />
                <Bar dataKey="leads" radius={[0, 6, 6, 0]}>
                  {data.categoryLeads.map((_, i) => (
                    <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card p-5">
          <h3 className="font-semibold text-sm mb-4">Lead Funnel</h3>
          <ResponsiveContainer width="100%" height={220}>
            <FunnelChart>
              <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #E7E9F0", fontSize: 12.5 }} />
              <Funnel dataKey="value" data={funnel} isAnimationActive>
                <LabelList position="right" dataKey="name" fill="#1F2430" stroke="none" fontSize={11.5} />
              </Funnel>
            </FunnelChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
