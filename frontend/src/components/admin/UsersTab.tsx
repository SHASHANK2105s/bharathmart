import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";
import { Role, User } from "../../types";
import { Pill, TextAction, StatusBadge, RowIcon } from "./shared";

const roleFilters: (Role | "ALL")[] = [
  "ALL",
  "BUYER",
  "SELLER",
  "CLIENT",
  "ENGINEER",
  "SUPPLIER",
  "DISTRIBUTOR",
  "AFFILIATE",
  "DELIVERY_PARTNER",
  "AGENT",
  "ADMIN",
  "SUPER_ADMIN",
  "FINANCE_ADMIN",
  "FINANCE_OFFICER",
  "MARKETING_MANAGER",
  "DEVOPS_ENGINEER",
  "SECURITY_OFFICER",
  "COMPLIANCE_OFFICER",
  "CATALOGUE_MANAGER",
  "CUSTOMER_SUCCESS_MANAGER",
  "LOGISTICS_MANAGER",
  "WAREHOUSE_MANAGER",
  "PROCUREMENT_MANAGER",
  "INTEGRATION_MANAGER",
  "SUPPORT_AGENT",
];

const roleColors: Record<Role, string> = {
  BUYER: "bg-brand-blue/10 text-brand-blue border-brand-blue/20",
  SELLER: "bg-brand-purple/10 text-brand-purple border-brand-purple/20",
  CLIENT: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  ENGINEER: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
  SUPPLIER: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  DISTRIBUTOR: "bg-purple-500/10 text-purple-400 border-purple-500/20",
  AFFILIATE: "bg-orange-500/10 text-orange-600 border-orange-500/20",
  DELIVERY_PARTNER: "bg-sky-500/10 text-sky-600 border-sky-500/20",
  AGENT: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  ADMIN: "bg-gray-800/10 text-gray-700 dark:text-dark-textMuted border-gray-300 dark:border-dark-border",
  SUPER_ADMIN: "bg-rose-500/15 text-rose-700 border-rose-300",
  FINANCE_ADMIN: "bg-gray-800/10 text-gray-700 dark:text-dark-textMuted border-gray-300 dark:border-dark-border",
  FINANCE_OFFICER: "bg-gray-800/10 text-gray-700 dark:text-dark-textMuted border-gray-300 dark:border-dark-border",
  MARKETING_MANAGER: "bg-amber-500/15 text-amber-700 border-amber-300",
  DEVOPS_ENGINEER: "bg-sky-500/15 text-sky-700 border-sky-300",
  SECURITY_OFFICER: "bg-red-500/15 text-red-700 border-red-300",
  COMPLIANCE_OFFICER: "bg-indigo-500/15 text-indigo-700 border-indigo-300",
  CATALOGUE_MANAGER: "bg-teal-500/15 text-teal-700 border-teal-300",
  CUSTOMER_SUCCESS_MANAGER: "bg-emerald-500/15 text-emerald-700 border-emerald-300",
  LOGISTICS_MANAGER: "bg-orange-500/15 text-orange-700 border-orange-300",
  WAREHOUSE_MANAGER: "bg-yellow-500/15 text-yellow-800 border-yellow-300",
  PROCUREMENT_MANAGER: "bg-violet-500/15 text-violet-700 border-violet-300",
  INTEGRATION_MANAGER: "bg-cyan-500/15 text-cyan-700 border-cyan-300",
  SUPPORT_AGENT: "bg-pink-500/15 text-pink-700 border-pink-300",
};

export default function UsersTab() {
  const { user: me } = useAuthStore();
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState<Role | "ALL">("ALL");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Set<string>>(new Set());
  const [errorMsg, setErrorMsg] = useState("");
  const isSuperAdmin = me?.role === "SUPER_ADMIN";

  function load() {
    setErrorMsg("");
    api
      .get("/admin/users", { params: { role: roleFilter, q: q || undefined, page } })
      .then((res) => {
        setUsers(res.data.users);
        setTotal(res.data.total);
      })
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Failed to load users."));
  }

  useEffect(load, [roleFilter, page]);

  function toggleEdit(id: string) {
    setEditing((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function toggleBan(u: User) {
    setErrorMsg("");
    try {
      const res = await api.patch(`/admin/users/${u.id}/ban`, { isBanned: !u.isBanned });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, isBanned: res.data.isBanned } : x)));
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to update user ban state.");
    }
  }

  async function changeRole(u: User, role: Role) {
    if (!confirm(`Change ${u.name}'s role to ${role}?`)) return;
    setErrorMsg("");
    try {
      const res = await api.patch(`/admin/users/${u.id}/role`, { role });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, role: res.data.role } : x)));
      toggleEdit(u.id);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Role update failed (Super Admin required).");
    }
  }

  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex flex-wrap gap-1.5">
          {roleFilters.map((r) => (
            <button
              key={r}
              onClick={() => {
                setRoleFilter(r);
                setPage(1);
              }}
              className={roleFilter === r ? "tab-glass-active" : "tab-glass"}
            >
              {r === "ALL" ? "All" : r === "FINANCE_ADMIN" ? "Finance Admin" : r.charAt(0) + r.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            load();
          }}
          className="ml-auto flex gap-2"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, email, or phone…"
            className="input-glass text-sm py-2 px-3 w-64"
          />
          <button type="submit" className="btn-blue text-xs py-2 px-4">
            Search
          </button>
        </form>
      </div>

      <div className="space-y-2">
        {errorMsg && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{errorMsg}</div>}
        {users.map((u) => {
          const isMe = u.id === me?.id;
          const isEditing = editing.has(u.id);
          return (
            <div key={u.id} className="card p-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon className="bg-brand-blue/10 text-brand-blue">{u.name.charAt(0).toUpperCase()}</RowIcon>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                      {u.name}
                      <StatusBadge label={u.role} className={roleColors[u.role]} />
                      {u.isBanned && <StatusBadge label="Banned" className="bg-brand-red/10 text-brand-red border-brand-red/20" />}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">
                      {u.email} {u.phone ? `· ${u.phone}` : ""}
                      {u.createdAt ? ` · joined ${new Date(u.createdAt).toLocaleDateString("en-IN")}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {isSuperAdmin && (
                    <Pill variant="primary" onClick={() => toggleEdit(u.id)} disabled={isMe}>
                      Edit role
                    </Pill>
                  )}
                  <TextAction variant={u.isBanned ? "success" : "danger"} onClick={() => toggleBan(u)} disabled={isMe}>
                    {u.isBanned ? "Unban" : "Ban"}
                  </TextAction>
                </div>
              </div>

              {isEditing && (
                <div className="mt-3 pt-3 border-t border-white/40 flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-gray-400">Change role:</span>
                  <select
                    value={u.role}
                    onChange={(e) => changeRole(u, e.target.value as Role)}
                    className="input-glass text-xs py-1.5 px-2"
                  >
                    {(
                      [
                        "BUYER",
                        "SELLER",
                        "CLIENT",
                        "ENGINEER",
                        "SUPPLIER",
                        "DISTRIBUTOR",
                        "AGENT",
                        "ADMIN",
                        "SUPER_ADMIN",
                        "FINANCE_ADMIN",
                        "FINANCE_OFFICER",
                        "MARKETING_MANAGER",
                        "DEVOPS_ENGINEER",
                        "SECURITY_OFFICER",
                        "COMPLIANCE_OFFICER",
                        "CATALOGUE_MANAGER",
                        "CUSTOMER_SUCCESS_MANAGER",
                        "LOGISTICS_MANAGER",
                        "WAREHOUSE_MANAGER",
                        "PROCUREMENT_MANAGER",
                        "INTEGRATION_MANAGER",
                        "SUPPORT_AGENT",
                      ] as Role[]
                    ).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          );
        })}
        {users.length === 0 && <p className="text-sm text-gray-400">No users match this filter.</p>}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-6">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="text-xs py-1.5 px-3 rounded-xl bg-white/50 border border-gray-300/60 disabled:opacity-40"
          >
            Prev
          </button>
          <span className="text-xs text-gray-500 dark:text-dark-textMuted">
            Page {page} of {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="text-xs py-1.5 px-3 rounded-xl bg-white/50 border border-gray-300/60 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
