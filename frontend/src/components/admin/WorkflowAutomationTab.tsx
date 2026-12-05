import { useEffect, useState } from "react";
import { Play, Plus, RefreshCw, ShieldCheck, Workflow } from "lucide-react";
import { api } from "../../api/client";
import { Pill, StatusBadge, TextAction } from "./shared";

interface WorkflowDef {
  id: string;
  name: string;
  description?: string;
  triggerEvent: string;
  conditions: Array<{ field: string; op: string; value: any }>;
  actions: Array<{ type: string; params?: Record<string, any> }>;
  retryMax: number;
  version: number;
  isEnabled: boolean;
  requiresApproval: boolean;
  _count?: { executions: number };
}

interface WorkflowExec {
  id: string;
  workflowId: string;
  workflowVersion: number;
  triggerEvent: string;
  status: string;
  attempts: number;
  errorMessage?: string | null;
  createdAt: string;
  workflow?: { name: string };
}

export default function WorkflowAutomationTab() {
  const [meta, setMeta] = useState<{ triggers: string[]; actions: string[] }>({ triggers: [], actions: [] });
  const [workflows, setWorkflows] = useState<WorkflowDef[]>([]);
  const [executions, setExecutions] = useState<WorkflowExec[]>([]);
  const [showBuilder, setShowBuilder] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [triggerEvent, setTriggerEvent] = useState("ORDER_CREATED");
  const [condField, setCondField] = useState("");
  const [condOp, setCondOp] = useState("gte");
  const [condVal, setCondVal] = useState("");
  const [actionType, setActionType] = useState("ESCALATE_EXCEPTION");
  const [actionMessage, setActionMessage] = useState("");
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [saving, setSaving] = useState(false);

  async function load() {
    const [mRes, wRes, eRes] = await Promise.all([
      api.get("/admin/v3/workflows/meta"),
      api.get("/admin/v3/workflows"),
      api.get("/admin/v3/workflows/executions"),
    ]);
    setMeta(mRes.data);
    setWorkflows(wRes.data);
    setExecutions(eRes.data);
  }

  useEffect(() => {
    load().catch(() => undefined);
  }, []);

  async function createWorkflow(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const conditions = condField.trim()
        ? [{ field: condField.trim(), op: condOp, value: Number.isNaN(Number(condVal)) ? condVal : Number(condVal) }]
        : [];
      const actions = [
        {
          type: actionType,
          params: {
            title: name,
            message: actionMessage || `Automated workflow: ${name}`,
            description: description || actionMessage || name,
          },
        },
      ];
      await api.post("/admin/v3/workflows", {
        name,
        description,
        triggerEvent,
        conditions,
        actions,
        requiresApproval,
        isEnabled: true,
      });
      setName("");
      setDescription("");
      setCondField("");
      setCondVal("");
      setActionMessage("");
      setShowBuilder(false);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function toggleWorkflow(wf: WorkflowDef) {
    await api.patch(`/admin/v3/workflows/${wf.id}/toggle`, { isEnabled: !wf.isEnabled });
    await load();
  }

  async function testTrigger(wf: WorkflowDef) {
    await api.post("/admin/v3/workflows/test-trigger", {
      triggerEvent: wf.triggerEvent,
      entityType: "TestEvent",
      entityId: `test_${Date.now()}`,
      payload: { totalAmount: 60000, status: "PENDING" },
    });
    await load();
  }

  async function replayExecution(execId: string) {
    await api.post(`/admin/v3/workflows/executions/${execId}/replay`);
    await load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Workflow size={20} className="text-brand-blue" />
            Workflow Automation Engine
          </h2>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted">
            Configure event-triggered rules with loop prevention, versioning, execution history, replay, and human-approval gates.
          </p>
        </div>
        <div className="flex gap-2">
          <Pill variant="outline" onClick={() => load()}>
            <RefreshCw size={14} className="inline mr-1" /> Refresh
          </Pill>
          <Pill variant="primary" onClick={() => setShowBuilder(!showBuilder)}>
            <Plus size={14} className="inline mr-1" /> {showBuilder ? "Close Builder" : "New Workflow"}
          </Pill>
        </div>
      </div>

      {showBuilder && (
        <form onSubmit={createWorkflow} className="card p-4 space-y-3">
          <h3 className="font-semibold text-sm">Create Event-Triggered Workflow</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Workflow Name" className="input-glass text-sm" />
            <select value={triggerEvent} onChange={(e) => setTriggerEvent(e.target.value)} className="input-glass text-sm">
              {meta.triggers.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className="input-glass text-sm w-full" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input value={condField} onChange={(e) => setCondField(e.target.value)} placeholder="Condition field (e.g. totalAmount)" className="input-glass text-xs" />
            <select value={condOp} onChange={(e) => setCondOp(e.target.value)} className="input-glass text-xs">
              {["eq", "neq", "gt", "gte", "lt", "lte", "contains"].map((op) => (
                <option key={op} value={op}>{op}</option>
              ))}
            </select>
            <input value={condVal} onChange={(e) => setCondVal(e.target.value)} placeholder="Condition value (e.g. 50000)" className="input-glass text-xs" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <select value={actionType} onChange={(e) => setActionType(e.target.value)} className="input-glass text-sm">
              {meta.actions.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            <input value={actionMessage} onChange={(e) => setActionMessage(e.target.value)} placeholder="Action message / note" className="input-glass text-sm" />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={requiresApproval} onChange={(e) => setRequiresApproval(e.target.checked)} />
            <ShieldCheck size={14} className="text-amber-600" />
            Require human approval before executing actions (recommended for sensitive financial/account workflows)
          </label>
          <Pill variant="primary" disabled={saving} type="submit">
            {saving ? "Saving..." : "Create Workflow v1"}
          </Pill>
        </form>
      )}

      {/* Configured Workflows */}
      <div className="space-y-3">
        <h3 className="font-semibold text-sm">Configured Workflows ({workflows.length})</h3>
        {workflows.map((wf) => (
          <div key={wf.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm">{wf.name}</span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-brand-blue/10 text-brand-blue">v{wf.version}</span>
                <StatusBadge label={wf.isEnabled ? "ENABLED" : "DISABLED"} className={wf.isEnabled ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"} />
                {wf.requiresApproval && <StatusBadge label="HUMAN APPROVAL" className="bg-amber-100 text-amber-800" />}
              </div>
              <p className="text-xs text-gray-500">
                Trigger: <span className="font-mono">{wf.triggerEvent}</span> · Actions: {wf.actions?.map((a) => a.type).join(", ")} · Runs: {wf._count?.executions ?? 0}
              </p>
            </div>
            <div className="flex gap-2">
              <TextAction variant="outline" onClick={() => testTrigger(wf)}>
                <Play size={12} className="inline mr-1" /> Test Fire
              </TextAction>
              <Pill variant="outline" onClick={() => toggleWorkflow(wf)}>
                {wf.isEnabled ? "Disable" : "Enable"}
              </Pill>
            </div>
          </div>
        ))}
      </div>

      {/* Execution History */}
      <div className="card p-4 space-y-3">
        <h3 className="font-semibold text-sm">Recent Execution History ({executions.length})</h3>
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {executions.map((ex) => (
            <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-gray-100 dark:border-dark-border pb-2">
              <div>
                <span className="font-semibold">{ex.workflow?.name || ex.workflowId}</span>
                <span className="text-gray-400 ml-2 font-mono">v{ex.workflowVersion} · {ex.triggerEvent}</span>
                {ex.errorMessage && <p className="text-red-600 mt-0.5">{ex.errorMessage}</p>}
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge
                  label={ex.status}
                  className={
                    ex.status === "COMPLETED"
                      ? "bg-green-100 text-green-700"
                      : ex.status === "FAILED"
                      ? "bg-red-100 text-red-700"
                      : "bg-amber-100 text-amber-800"
                  }
                />
                {(ex.status === "FAILED" || ex.status === "COMPLETED") && (
                  <TextAction variant="outline" onClick={() => replayExecution(ex.id)}>
                    Replay
                  </TextAction>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
