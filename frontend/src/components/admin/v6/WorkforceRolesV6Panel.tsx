import { FormEvent, useEffect, useState } from "react";
import { Key, ShieldCheck, UserPlus, UserX } from "lucide-react";
import { api } from "../../../api/client";
import { useAuthStore } from "../../../store/authStore";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";

export default function WorkforceRolesV6Panel() {
  const { user: currentUser } = useAuthStore();
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  const [employeesData, setEmployeesData] = useState<any>(null);
  const [rolesData, setRolesData] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"employees" | "roles" | "audit">("employees");
  const [q, setQ] = useState("");
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ role: "", department: "", title: "", approvalLimitInr: "", reason: "Role and profile governance update" });
  const [activityDrawer, setActivityDrawer] = useState<{ userId: string; name: string; items: any[] } | null>(null);
  const [newRoleForm, setNewRoleForm] = useState({ roleKey: "", displayName: "", description: "", permissionsCsv: "" });

  const [onboardForm, setOnboardForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "DEVOPS_ENGINEER",
    department: "ENGINEERING",
    teamName: "",
    title: "",
    approvalLimitInr: "50000",
  });

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [eRes, rRes, aRes] = await Promise.all([
        api.get("/v6/workforce/employees", { params: q ? { q } : undefined }),
        api.get("/v6/workforce/roles"),
        api.get("/v6/workforce/audit-history"),
      ]);
      setEmployeesData(eRes.data);
      setRolesData(rRes.data);
      setAuditLogs(aRes.data || []);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Workforce & Role Governance.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onboardEmployee(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post("/v6/workforce/employees/onboard", {
        ...onboardForm,
        approvalLimitInr: Number(onboardForm.approvalLimitInr) || 0,
      });
      setOnboardForm({ name: "", email: "", password: "", role: "DEVOPS_ENGINEER", department: "ENGINEERING", teamName: "", title: "", approvalLimitInr: "50000" });
      setMsg("Specialized employee onboarded with isolated role permissions.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Onboarding failed (Super Admin required).");
    }
  }

  async function toggleSuspend(userId: string, currentlySuspended: boolean) {
    const reason = prompt(`Reason to ${currentlySuspended ? "reactivate" : "suspend"} employee (min 3 chars):`);
    if (!reason || reason.trim().length < 3) return;
    try {
      await api.post(`/v6/workforce/employees/${userId}/suspend`, { suspend: !currentlySuspended, reason: reason.trim() });
      setMsg(`Employee ${currentlySuspended ? "reactivated" : "suspended and sessions revoked"}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Suspension action failed.");
    }
  }

  async function revokeSessions(userId: string) {
    if (!confirm("Revoke all active refresh sessions for this employee?")) return;
    const res = await api.post(`/v6/workforce/employees/${userId}/revoke-sessions`);
    setMsg(`Revoked ${res.data?.revokedCount || 0} active session(s).`);
    await loadAll();
  }

  async function togglePermission(roleKey: string, currentPerms: string[], perm: string) {
    if (!isSuperAdmin) return;
    const reason = prompt(`Audit reason for updating ${roleKey} permissions:`);
    if (!reason || reason.trim().length < 3) return;
    const next = currentPerms.includes(perm) ? currentPerms.filter((p) => p !== perm) : [...currentPerms, perm];
    try {
      await api.put(`/v6/workforce/roles/${roleKey}/permissions`, { permissions: next, reason: reason.trim() });
      setMsg(`Permissions updated for ${roleKey}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Permission update rejected.");
    }
  }

  async function saveEmployeeEdit(e: FormEvent, userId: string) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.patch(`/v6/workforce/employees/${userId}`, {
        role: editForm.role || undefined,
        department: editForm.department || undefined,
        title: editForm.title || undefined,
        approvalLimitInr: editForm.approvalLimitInr ? Number(editForm.approvalLimitInr) : undefined,
        reason: (editForm.reason || "Role and profile governance update").trim(),
      });
      setEditingUserId(null);
      setMsg("Employee role, department, and approval limit updated.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to update employee profile.");
    }
  }

  async function loadEmployeeActivity(userId: string, name: string) {
    setError("");
    try {
      const res = await api.get(`/v6/workforce/employees/${userId}/activity`);
      const items = Array.isArray(res.data)
        ? res.data
        : [
            ...(res.data?.audits || []),
            ...(res.data?.permissionChanges || []),
            ...(res.data?.logins || []).map((l: any) => ({ ...l, action: "LOGIN", reason: l.ip || l.deviceLabel || "Session login" })),
          ];
      setActivityDrawer({ userId, name, items });
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load employee activity.");
    }
  }

  async function createCustomRole(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      const permissions = newRoleForm.permissionsCsv
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await api.post("/v6/workforce/roles", {
        roleKey: newRoleForm.roleKey.trim().toUpperCase(),
        displayName: newRoleForm.displayName.trim(),
        description: newRoleForm.description.trim(),
        permissions,
      });
      setNewRoleForm({ roleKey: "", displayName: "", description: "", permissionsCsv: "" });
      setMsg("Custom role created.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to create custom role.");
    }
  }

  return (
    <V6PanelShell
      title="Centralized Role & Workforce Management"
      subtitle="Strict least-privilege role governance, employee onboarding/suspension, session revocation, and audited permission matrix."
      ownerRole="SUPER_ADMIN"
      loading={loading}
      error={error}
      onRefresh={loadAll}
    >
      {msg && <div className="card p-3 bg-emerald-50 border-emerald-200 text-emerald-700 text-xs font-semibold">{msg}</div>}

      <div className="flex flex-wrap items-center gap-2">
        {[
          { k: "employees", label: `Workforce (${employeesData?.employees?.length || 0})` },
          { k: "roles", label: `Role Permission Matrix (${rolesData?.roles?.length || 0})` },
          { k: "audit", label: `Permission Audit (${auditLogs.length})` },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setSubTab(t.k as any)} className={subTab === t.k ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            {t.label}
          </button>
        ))}
        <form onSubmit={(e) => { e.preventDefault(); loadAll(); }} className="ml-auto flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search staff…" className="input-glass text-xs w-48" />
          <button type="submit" className="btn-blue text-xs px-3">Search</button>
        </form>
      </div>

      {subTab === "employees" && (
        <div className="space-y-4">
          {isSuperAdmin && (
            <form onSubmit={onboardEmployee} className="card p-4 grid md:grid-cols-4 gap-2.5 text-xs">
              <input required value={onboardForm.name} onChange={(e) => setOnboardForm({ ...onboardForm, name: e.target.value })} placeholder="Full name" className="input-glass" />
              <input required type="email" value={onboardForm.email} onChange={(e) => setOnboardForm({ ...onboardForm, email: e.target.value })} placeholder="Corporate email" className="input-glass" />
              <input required type="password" value={onboardForm.password} onChange={(e) => setOnboardForm({ ...onboardForm, password: e.target.value })} placeholder="Initial password (min 8)" className="input-glass" />
              <select value={onboardForm.role} onChange={(e) => setOnboardForm({ ...onboardForm, role: e.target.value })} className="input-glass">
                {(employeesData?.roles || []).map((r: string) => <option key={r} value={r}>{r}</option>)}
              </select>
              <input required value={onboardForm.department} onChange={(e) => setOnboardForm({ ...onboardForm, department: e.target.value })} placeholder="Department (e.g. SECURITY)" className="input-glass" />
              <input required value={onboardForm.title} onChange={(e) => setOnboardForm({ ...onboardForm, title: e.target.value })} placeholder="Job Title" className="input-glass" />
              <input type="number" value={onboardForm.approvalLimitInr} onChange={(e) => setOnboardForm({ ...onboardForm, approvalLimitInr: e.target.value })} placeholder="Approval Limit ₹" className="input-glass" />
              <button type="submit" className="btn-blue text-xs py-2 px-3 inline-flex items-center justify-center gap-1"><UserPlus size={13} /> Onboard Staff</button>
            </form>
          )}

          {(employeesData?.employees || []).length === 0 ? <V6EmptyState message="No operational staff found." /> : employeesData.employees.map((row: any) => {
            const u = row.user;
            const emp = row.employeeProfile;
            const suspended = Boolean(u.isBanned || (emp && (!emp.isActive || emp.suspendedAt)));
            return (
              <div key={u.id} className="card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-bold flex items-center gap-2 flex-wrap">
                    {u.name} ({u.email})
                    <V6StatusChip label={u.role} tone="info" />
                    <V6StatusChip label={suspended ? "SUSPENDED" : "ACTIVE"} tone={suspended ? "bad" : "good"} />
                  </p>
                  <p className="text-gray-500 mt-0.5">
                    Dept: {emp?.department || "UNASSIGNED"} · Title: {emp?.title || u.role} · Limit: ₹{(emp?.approvalLimitInr ?? 0).toLocaleString("en-IN")} · Active Sessions: {row.activeSessionsCount}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => loadEmployeeActivity(u.id, u.name)} className="tab-glass text-[11px]">Activity</button>
                  {isSuperAdmin && u.id !== currentUser?.id && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUserId(editingUserId === u.id ? null : u.id);
                          setEditForm({
                            role: u.role,
                            department: emp?.department || "",
                            title: emp?.title || "",
                            approvalLimitInr: String(emp?.approvalLimitInr ?? 0),
                            reason: "Role and profile governance update",
                          });
                        }}
                        className="tab-glass text-[11px]"
                      >
                        Edit
                      </button>
                      <button type="button" onClick={() => revokeSessions(u.id)} className="tab-glass text-[11px]"><Key size={11} className="inline mr-1" /> Revoke Sessions</button>
                      <button type="button" onClick={() => toggleSuspend(u.id, suspended)} className="tab-glass text-[11px] text-red-600"><UserX size={11} className="inline mr-1" /> {suspended ? "Reactivate" : "Suspend"}</button>
                    </>
                  )}
                </div>
                {editingUserId === u.id && (
                  <form onSubmit={(e) => saveEmployeeEdit(e, u.id)} className="w-full grid md:grid-cols-6 gap-2 pt-2 border-t text-xs">
                    <select value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })} className="input-glass">
                      {(employeesData?.roles || []).map((r: string) => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <input value={editForm.department} onChange={(e) => setEditForm({ ...editForm, department: e.target.value })} placeholder="Department" className="input-glass" />
                    <input value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} placeholder="Title" className="input-glass" />
                    <input type="number" value={editForm.approvalLimitInr} onChange={(e) => setEditForm({ ...editForm, approvalLimitInr: e.target.value })} placeholder="Approval Limit ₹" className="input-glass" />
                    <input required minLength={3} value={editForm.reason} onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })} placeholder="Audit reason (min 3 chars)" className="input-glass" />
                    <button type="submit" className="btn-blue text-xs px-3">Save Changes</button>
                  </form>
                )}
              </div>
            );
          })}
          {activityDrawer && (
            <div className="card p-4 bg-blue-50/60 border-blue-200 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <h4 className="font-bold">Employee Activity History — {activityDrawer.name}</h4>
                <button type="button" onClick={() => setActivityDrawer(null)} className="tab-glass text-[11px]">Close</button>
              </div>
              {activityDrawer.items.length === 0 ? (
                <p className="text-gray-500">No recent audit actions logged for this staff member.</p>
              ) : (
                activityDrawer.items.slice(0, 10).map((it: any, idx: number) => (
                  <div key={it.id || idx} className="flex justify-between border-b pb-1">
                    <span>{it.action || it.targetType}: {it.reason || it.summary || it.targetId}</span>
                    <span className="text-[11px] text-gray-400">{it.createdAt ? new Date(it.createdAt).toLocaleString("en-IN") : "-"}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {subTab === "roles" && rolesData && (
        <div className="space-y-3">
          {isSuperAdmin && (
            <form onSubmit={createCustomRole} className="card p-4 grid md:grid-cols-4 gap-2.5 text-xs">
              <input required value={newRoleForm.roleKey} onChange={(e) => setNewRoleForm({ ...newRoleForm, roleKey: e.target.value })} placeholder="ROLE_KEY (e.g. TAX_AUDITOR)" className="input-glass" />
              <input required value={newRoleForm.displayName} onChange={(e) => setNewRoleForm({ ...newRoleForm, displayName: e.target.value })} placeholder="Display Name" className="input-glass" />
              <input required value={newRoleForm.description} onChange={(e) => setNewRoleForm({ ...newRoleForm, description: e.target.value })} placeholder="Role scope & responsibility" className="input-glass" />
              <button type="submit" className="btn-blue text-xs px-3">Create Custom Role</button>
              <input value={newRoleForm.permissionsCsv} onChange={(e) => setNewRoleForm({ ...newRoleForm, permissionsCsv: e.target.value })} placeholder="Comma-separated permissions (optional)" className="input-glass md:col-span-4" />
            </form>
          )}
          {(rolesData.roles || []).map((r: any) => (
            <div key={r.id} className="card p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold flex items-center gap-2"><ShieldCheck size={14} className="text-brand-blue" /> {r.displayName} (<span className="font-mono">{r.roleKey}</span>)</span>
                <span className="text-[11px] text-gray-500">{r.permissions.length} permission(s)</span>
              </div>
              <p className="text-gray-500">{r.description}</p>
              <div className="flex flex-wrap gap-1.5">
                {(rolesData.availablePermissions || []).map((perm: string) => {
                  const has = r.permissions.includes(perm);
                  return (
                    <button
                      key={perm}
                      type="button"
                      disabled={!isSuperAdmin}
                      onClick={() => togglePermission(r.roleKey, r.permissions, perm)}
                      className={`text-[10px] px-2 py-0.5 rounded border ${has ? "bg-brand-blue/15 text-brand-blue border-brand-blue/30 font-semibold" : "bg-gray-50 text-gray-400 border-gray-200"}`}
                    >
                      {perm}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === "audit" && (
        <div className="space-y-2">
          {auditLogs.length === 0 ? <V6EmptyState message="No permission change history recorded yet." /> : auditLogs.map((a) => (
            <div key={a.id} className="card p-3 flex justify-between text-xs">
              <span><strong>[{a.targetType}]</strong> {a.targetId} — {a.reason}</span>
              <span className="text-[11px] text-gray-400">{new Date(a.createdAt).toLocaleString("en-IN")}</span>
            </div>
          ))}
        </div>
      )}
    </V6PanelShell>
  );
}
