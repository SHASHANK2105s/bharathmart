import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { AgentProfile } from "../../types";

const statusFilters = ["ALL", "PENDING", "APPROVED", "REJECTED", "SUSPENDED"] as const;

const statusColors: Record<string, string> = {
  PENDING: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  APPROVED: "bg-green-100 text-green-700 border-green-200",
  REJECTED: "bg-brand-red/10 text-brand-red border-brand-red/20",
  SUSPENDED: "bg-gray-100 text-gray-500 border-gray-200",
};

export default function AgentsTab() {
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("PENDING");

  function load() {
    api.get("/admin/agents", { params: { status } }).then((res) => setAgents(res.data));
  }

  useEffect(load, [status]);

  async function decide(id: string, next: "APPROVED" | "REJECTED" | "SUSPENDED") {
    await api.patch(`/admin/agents/${id}/status`, { status: next });
    load();
  }

  return (
    <div>
      <div className="flex gap-1.5 flex-wrap mb-4">
        {statusFilters.map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={status === s ? "tab-glass-active" : "tab-glass"}>
            {s === "ALL" ? "All" : s.charAt(0) + s.slice(1).toLowerCase()}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {agents.map((a) => (
          <div key={a.id} className="card p-4 flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="font-semibold text-sm flex items-center gap-2">
                {a.user?.name ?? "Agent"}
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusColors[a.status]}`}>
                  {a.status}
                </span>
              </p>
              <p className="text-xs text-gray-500">
                {a.serviceArea ?? "—"} {a.city ? `· ${a.city}, ${a.state ?? ""}` : ""}
              </p>
              <p className="text-xs text-gray-400">
                {a.user?.email} {a.user?.phone ? `· ${a.user.phone}` : ""}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              {a.status !== "APPROVED" && (
                <button onClick={() => decide(a.id, "APPROVED")} className="btn-blue text-xs py-1.5 px-3">
                  Approve
                </button>
              )}
              {a.status === "APPROVED" && (
                <button
                  onClick={() => decide(a.id, "SUSPENDED")}
                  className="text-xs py-1.5 px-3 rounded-xl bg-white/50 backdrop-blur-md border border-gray-300/60 text-gray-500 font-semibold shadow-glass-sm hover:bg-white/80 transition-all duration-200"
                >
                  Suspend
                </button>
              )}
              {a.status !== "REJECTED" && (
                <button
                  onClick={() => decide(a.id, "REJECTED")}
                  className="text-xs py-1.5 px-3 rounded-xl bg-white/50 backdrop-blur-md border border-brand-red/50 text-brand-red font-semibold shadow-glass-sm hover:bg-brand-red hover:text-white hover:border-brand-red transition-all duration-200"
                >
                  Reject
                </button>
              )}
            </div>
          </div>
        ))}
        {agents.length === 0 && <p className="text-sm text-gray-400">No agents match this filter.</p>}
      </div>
    </div>
  );
}
