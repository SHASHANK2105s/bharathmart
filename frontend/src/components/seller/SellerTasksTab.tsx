import { useEffect, useState } from "react";
import { CheckCircle2, ClipboardList, RefreshCw } from "lucide-react";
import { api } from "../../api/client";
import { Pill, StatusBadge, TextAction } from "../admin/shared";

interface SellerTaskItem {
  id: string;
  taskType: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  status: "OPEN" | "IN_PROGRESS" | "DONE" | "DISMISSED";
  title: string;
  description: string;
  actionPath?: string | null;
  dueAt?: string | null;
}

export default function SellerTasksTab({ onNavigateTab }: { onNavigateTab?: (tab: string) => void }) {
  const [summary, setSummary] = useState<any>(null);
  const [tasks, setTasks] = useState<SellerTaskItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("OPEN");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await api.get("/seller-tasks/today", {
        params: { status: statusFilter },
      });
      setSummary(res.data.summary);
      setTasks(res.data.tasks || []);
      setSelectedIds([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  async function updateTask(id: string, status: "IN_PROGRESS" | "DONE" | "DISMISSED") {
    await api.patch(`/seller-tasks/${id}`, { status });
    await load();
  }

  async function bulkComplete(status: "DONE" | "DISMISSED") {
    if (selectedIds.length === 0) return;
    await api.post("/seller-tasks/bulk", { taskIds: selectedIds, status });
    await load();
  }

  function handleQuickAction(actionPath?: string | null) {
    if (!actionPath || !onNavigateTab) return;
    const m = actionPath.match(/tab=([a-zA-Z0-9_]+)/);
    if (m) onNavigateTab(m[1]);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <ClipboardList size={20} className="text-brand-blue" />
            Today&apos;s Seller Business Task Center
          </h2>
          <p className="text-xs text-gray-500">
            Actionable daily checklist across orders, enquiries, quotations, low stock, returns, documents, and settlements.
          </p>
        </div>
        <Pill variant="outline" onClick={() => load()}>
          <RefreshCw size={14} className="inline mr-1" /> Refresh Tasks
        </Pill>
      </div>

      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="card p-3"><p className="text-xs text-gray-500">Open Tasks Today</p><p className="text-xl font-bold">{summary.totalOpen}</p></div>
          <div className="card p-3"><p className="text-xs text-gray-500">Urgent</p><p className="text-xl font-bold text-red-600">{summary.urgentCount}</p></div>
          <div className="card p-3"><p className="text-xs text-gray-500">High Priority</p><p className="text-xl font-bold text-amber-600">{summary.highCount}</p></div>
          <div className="card p-3"><p className="text-xs text-gray-500">Completed</p><p className="text-xl font-bold text-emerald-600">{summary.completedCount}</p></div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {["OPEN", "IN_PROGRESS", "DONE", "ALL"].map((s) => (
            <button key={s} onClick={() => setStatusFilter(s)} className={statusFilter === s ? "tab-glass-active" : "tab-glass"}>
              {s.replace("_", " ")}
            </button>
          ))}
        </div>
        {selectedIds.length > 0 && (
          <div className="flex gap-2">
            <Pill variant="primary" onClick={() => bulkComplete("DONE")}>Mark {selectedIds.length} Done</Pill>
            <Pill variant="outline" onClick={() => bulkComplete("DISMISSED")}>Dismiss Selected</Pill>
          </div>
        )}
      </div>

      <div className="space-y-2">
        {loading ? (
          <div className="card p-6 text-center text-xs text-gray-500">Loading your operational task queue...</div>
        ) : tasks.length === 0 ? (
          <div className="card p-6 text-center text-sm text-emerald-600 flex flex-col items-center gap-2">
            <CheckCircle2 size={24} /> All caught up in {statusFilter} tasks!
          </div>
        ) : (
          tasks.map((t) => (
            <div key={t.id} className="card p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(t.id)}
                  onChange={(e) =>
                    setSelectedIds((prev) => (e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)))
                  }
                  className="mt-1"
                />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <StatusBadge
                      label={t.priority}
                      className={
                        t.priority === "URGENT"
                          ? "bg-red-100 text-red-700"
                          : t.priority === "HIGH"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-blue-100 text-blue-700"
                      }
                    />
                    <span className="text-[11px] font-mono text-gray-400">{t.taskType}</span>
                    {t.dueAt && <span className="text-[11px] text-gray-500">Due: {new Date(t.dueAt).toLocaleDateString()}</span>}
                  </div>
                  <p className="font-semibold text-sm mt-0.5">{t.title}</p>
                  <p className="text-xs text-gray-500">{t.description}</p>
                </div>
              </div>
              <div className="flex gap-2">
                {t.actionPath && <TextAction variant="outline" onClick={() => handleQuickAction(t.actionPath)}>Open</TextAction>}
                {t.status !== "DONE" && <Pill variant="primary" onClick={() => updateTask(t.id, "DONE")}>Done</Pill>}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
