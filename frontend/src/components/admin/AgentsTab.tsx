import { useEffect, useState } from "react";
import { Briefcase } from "lucide-react";
import { api } from "../../api/client";
import { AgentProfile } from "../../types";
import { Pill, TextAction, StatusBadge, RowIcon } from "./shared";

const statusFilters = ["ALL", "PENDING", "APPROVED", "REJECTED", "SUSPENDED"] as const;

const statusColors: Record<string, string> = {
  PENDING: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  APPROVED: "bg-green-100 text-green-700 border-green-200",
  REJECTED: "bg-brand-red/10 text-brand-red border-brand-red/20",
  SUSPENDED: "bg-gray-100 dark:bg-dark-surface text-gray-500 dark:text-dark-textMuted border-gray-200 dark:border-dark-border",
};

export default function AgentsTab() {
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("PENDING");
  const [errorMsg, setErrorMsg] = useState("");

  function load() {
    setErrorMsg("");
    api
      .get("/admin/agents", { params: { status } })
      .then((res) => setAgents(res.data || []))
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Failed to load field agents."));
  }

  useEffect(load, [status]);

  async function decide(id: string, next: "APPROVED" | "REJECTED" | "SUSPENDED") {
    setErrorMsg("");
    try {
      await api.patch(`/admin/agents/${id}/status`, { status: next });
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to update agent status.");
    }
  }

  return (
    <div>
      {errorMsg && <div className="card p-3 mb-3 border-red-300 bg-red-50 text-red-700 text-xs">{errorMsg}</div>}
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
            <div className="flex items-center gap-3 min-w-0">
              <RowIcon className="bg-brand-yellow/20 text-yellow-700">
                <Briefcase size={16} />
              </RowIcon>
              <div className="min-w-0">
                <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                  {a.user?.name ?? "Agent"}
                  <StatusBadge label={a.status} className={statusColors[a.status]} />
                </p>
                <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">
                  {a.serviceArea ?? "—"} {a.city ? `· ${a.city}, ${a.state ?? ""}` : ""}
                </p>
                <p className="text-xs text-gray-400 truncate">
                  {a.user?.email} {a.user?.phone ? `· ${a.user.phone}` : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {a.status !== "APPROVED" && (
                <Pill variant="primary" onClick={() => decide(a.id, "APPROVED")}>
                  Approve
                </Pill>
              )}
              {a.status === "APPROVED" && (
                <TextAction variant="outline" onClick={() => decide(a.id, "SUSPENDED")}>
                  Suspend
                </TextAction>
              )}
              {a.status !== "REJECTED" && (
                <TextAction variant="danger" onClick={() => decide(a.id, "REJECTED")}>
                  Reject
                </TextAction>
              )}
            </div>
          </div>
        ))}
        {agents.length === 0 && <p className="text-sm text-gray-400">No agents match this filter.</p>}
      </div>
    </div>
  );
}
