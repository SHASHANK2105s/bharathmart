import { useEffect, useState } from "react";
import { Check, Plus, ShieldCheck, Users, X } from "lucide-react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";
import { Pill, StatusBadge } from "./shared";

export default function TeamAndApprovalsTab() {
  const { user: currentUser } = useAuthStore();
  const canManageTeam = currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN";
  const [approvals, setApprovals] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [staffUsers, setStaffUsers] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState("");
  const [showEmpForm, setShowEmpForm] = useState(false);
  const [empForm, setEmpForm] = useState({
    userId: "",
    department: "OPERATIONS",
    title: "Operations Specialist",
    approvalLimitInr: "50000",
  });

  async function load() {
    const [aRes, eRes] = await Promise.all([
      api.get("/admin/v3/team/approvals", { params: { status: statusFilter } }),
      api.get("/admin/v3/team/employees"),
    ]);
    setApprovals(aRes.data);
    setEmployees(eRes.data.employees || []);
    setStaffUsers(eRes.data.staffUsers || []);
  }

  useEffect(() => {
    load().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  async function decide(id: string, decision: "APPROVED" | "REJECTED") {
    setErrorMsg("");
    const note = (decisionNotes[id] || "").trim();
    if (note.length < 3) {
      setErrorMsg("Decision note (min 3 characters) is required for audit trail.");
      return;
    }
    try {
      await api.patch(`/admin/v3/team/approvals/${id}/decide`, { decision, decisionNote: note });
      await load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to process approval decision.");
    }
  }

  async function saveEmployee(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    if (!empForm.userId) return;
    try {
      await api.post("/admin/v3/team/employees", {
        userId: empForm.userId,
        department: empForm.department,
        title: empForm.title,
        approvalLimitInr: Number(empForm.approvalLimitInr) || 0,
        workQueues: [empForm.department],
      });
      setShowEmpForm(false);
      await load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to register employee role.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <ShieldCheck size={20} className="text-brand-blue" />
            Internal Team &amp; Approval Management
          </h2>
          <p className="text-xs text-gray-500">Enforces separation of duties (initiator cannot self-approve financial/high-risk actions) and per-employee approval limits.</p>
        </div>
        {canManageTeam && (
          <Pill variant="primary" onClick={() => setShowEmpForm(!showEmpForm)}>
            <Plus size={14} className="inline mr-1" /> Register Employee Role
          </Pill>
        )}
      </div>

      {errorMsg && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{errorMsg}</div>}

      {showEmpForm && (
        <form onSubmit={saveEmployee} className="card p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <select required value={empForm.userId} onChange={(e) => setEmpForm({ ...empForm, userId: e.target.value })} className="input-glass text-xs">
            <option value="">Select staff user...</option>
            {staffUsers.map((u) => (
              <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
            ))}
          </select>
          <select value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} className="input-glass text-xs">
            {["OPERATIONS", "FINANCE", "TRUST_SAFETY", "SUPPORT", "ENGINEERING"].map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <input value={empForm.title} onChange={(e) => setEmpForm({ ...empForm, title: e.target.value })} placeholder="Title" className="input-glass text-xs" />
          <div className="flex gap-2">
            <input type="number" value={empForm.approvalLimitInr} onChange={(e) => setEmpForm({ ...empForm, approvalLimitInr: e.target.value })} placeholder="Limit ₹" className="input-glass text-xs w-28" />
            <Pill variant="primary" type="submit">Save</Pill>
          </div>
        </form>
      )}

      {/* Approval Queue */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm">Approval Queue</h3>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-glass text-xs">
            {["PENDING", "APPROVED", "REJECTED", "ALL"].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        {approvals.length === 0 ? (
          <div className="card p-6 text-center text-xs text-gray-400">No approval requests in {statusFilter} state.</div>
        ) : (
          approvals.map((a) => (
            <div key={a.id} className="card p-4 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-brand-blue/10 text-brand-blue">{a.actionType}</span>
                    <StatusBadge label={a.status} className={a.status === "APPROVED" ? "bg-green-100 text-green-700" : a.status === "REJECTED" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"} />
                    {a.amountInr != null && <span className="text-xs font-bold">₹{a.amountInr.toLocaleString("en-IN")}</span>}
                  </div>
                  <p className="font-semibold text-sm mt-1">{a.title}</p>
                  <p className="text-xs text-gray-500">{a.description}</p>
                  <p className="text-[11px] text-gray-400 mt-1">
                    Initiator: {a.initiatorEmail || a.initiatorId} {a.approverEmail ? `· Decided by: ${a.approverEmail}` : ""}
                  </p>
                </div>
              </div>
              {a.status === "PENDING" && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-100">
                  <input
                    value={decisionNotes[a.id] || ""}
                    onChange={(e) => setDecisionNotes({ ...decisionNotes, [a.id]: e.target.value })}
                    placeholder="Decision rationale (required)..."
                    className="input-glass text-xs flex-1 min-w-[200px]"
                  />
                  <Pill variant="primary" onClick={() => decide(a.id, "APPROVED")}><Check size={12} className="inline mr-1" /> Approve</Pill>
                  <Pill variant="outline" onClick={() => decide(a.id, "REJECTED")}><X size={12} className="inline mr-1" /> Reject</Pill>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Employees */}
      <div className="card p-4 space-y-2">
        <h3 className="font-semibold text-sm flex items-center gap-1.5"><Users size={15} /> Internal Operations Team ({employees.length})</h3>
        {employees.map((e) => (
          <div key={e.id} className="flex justify-between text-xs border-b border-gray-100 dark:border-dark-border pb-1.5">
            <span><strong>{e.user?.name || e.userId}</strong> ({e.user?.email}) — {e.title} [{e.department}]</span>
            <span className="font-mono">Limit: ₹{e.approvalLimitInr.toLocaleString("en-IN")}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
