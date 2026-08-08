import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { Report } from "../../types";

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
            <div>
              <p className="font-semibold text-sm">
                {r.targetType === "PRODUCT" ? r.product?.name : r.seller?.companyName}
                <span className="ml-2 text-xs font-normal text-gray-400">({r.targetType.toLowerCase()})</span>
              </p>
              <p className="text-xs text-gray-500">{r.reason}</p>
              {r.reporter && <p className="text-xs text-gray-400 mt-1">Reported by {r.reporter.name}</p>}
            </div>
            {status === "OPEN" && (
              <div className="flex gap-2 shrink-0">
                <button onClick={() => decide(r.id, "RESOLVED")} className="btn-blue text-xs py-1.5 px-3">
                  Mark Resolved
                </button>
                <button
                  onClick={() => decide(r.id, "DISMISSED")}
                  className="text-xs py-1.5 px-3 rounded-xl bg-white/50 backdrop-blur-md border border-gray-300/60 text-gray-500 font-semibold shadow-glass-sm hover:bg-white/80 transition-all duration-200"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        ))}
        {reports.length === 0 && <p className="text-sm text-gray-400">No {status.toLowerCase()} reports.</p>}
      </div>
    </div>
  );
}
