import { useEffect, useState } from "react";
import { Flag } from "lucide-react";
import { api } from "../../api/client";
import { Report } from "../../types";
import { Pill, TextAction, RowIcon } from "./shared";

const statusFilters = ["OPEN", "RESOLVED", "DISMISSED"] as const;

export default function ReportsTab() {
  const [reports, setReports] = useState<Report[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("OPEN");

  function load() {
    api.get("/admin/reports", { params: { status } }).then((res) => setReports(res.data));
  }

  useEffect(load, [status]);

  async function decide(id: string, next: "RESOLVED" | "DISMISSED") {
    await api.patch(`/admin/reports/${id}/status`, { status: next });
    load();
  }

  return (
    <div>
      <div className="flex gap-1.5 mb-4">
        {statusFilters.map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={status === s ? "tab-glass-active" : "tab-glass"}>
            {s.charAt(0) + s.slice(1).toLowerCase()}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {reports.map((r) => (
          <div key={r.id} className="card p-4 flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <RowIcon className="bg-brand-red/10 text-brand-red">
                <Flag size={16} />
              </RowIcon>
              <div className="min-w-0">
                <p className="font-semibold text-sm">
                  {r.targetType === "PRODUCT" ? r.product?.name : r.seller?.companyName}
                  <span className="ml-2 text-xs font-normal text-gray-400">({r.targetType.toLowerCase()})</span>
                </p>
                <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">{r.reason}</p>
                {r.reporter && <p className="text-xs text-gray-400 mt-1">Reported by {r.reporter.name}</p>}
              </div>
            </div>
            {status === "OPEN" && (
              <div className="flex items-center gap-3 shrink-0">
                <Pill variant="primary" onClick={() => decide(r.id, "RESOLVED")}>
                  Mark Resolved
                </Pill>
                <TextAction variant="outline" onClick={() => decide(r.id, "DISMISSED")}>
                  Dismiss
                </TextAction>
              </div>
            )}
          </div>
        ))}
        {reports.length === 0 && <p className="text-sm text-gray-400">No {status.toLowerCase()} reports.</p>}
      </div>
    </div>
  );
}
